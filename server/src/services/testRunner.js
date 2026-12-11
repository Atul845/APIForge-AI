const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const TEST_TIMEOUT_MS = 30_000;

// Test runs must happen inside the repo tree (not the OS temp directory) —
// Node's require() resolves modules by walking UP from the requiring file's
// own location looking for a node_modules folder. A folder under the OS temp
// directory (e.g. Windows' AppData\Local\Temp) has no node_modules anywhere
// above it, so packages like `supertest` would be unresolvable even though
// they're correctly installed in the monorepo. Nesting the run folder under
// server/tmp/ means the walk-up finds this repo's (possibly hoisted)
// node_modules normally, exactly like any other test file in the project would.
const RUNS_BASE_DIR = path.join(__dirname, '..', '..', 'tmp', 'test-runs');

/**
 * Write generated test files + a minimal jest config into an isolated run
 * directory (inside the repo, see RUNS_BASE_DIR above), then run Jest in a
 * child process against the target project's app entry point. Returns
 * structured pass/fail results.
 *
 * Security: runs with a hard timeout and in a directory scoped to this run
 * only, cleaned up afterward. Per project spec section 19, this still
 * executes code from the analyzed project (its app.js/routes/controllers)
 * — that is inherent to "run the generated integration tests" and is
 * documented in the README as requiring an isolated/trusted development
 * environment. This is not a full OS-level sandbox (e.g. no container/VM
 * isolation) — treat generated tests the same as any other test suite
 * you'd run locally: only against code you trust.
 */
async function runGeneratedTests({ testFiles, projectRootDir, appEntryRelativePath }) {
  const runId = `run-${Date.now()}`;
  const workDir = path.join(RUNS_BASE_DIR, runId);
  fs.mkdirSync(workDir, { recursive: true });

  try {
    // Resolve the app entry point the generated tests require().
    const appAbsolutePath = path.join(projectRootDir, appEntryRelativePath);
    if (!fs.existsSync(appAbsolutePath)) {
      return {
        success: false,
        error: `Could not find app entry point. Looked for "${appEntryRelativePath}" inside project root "${projectRootDir}" (resolved to: ${appAbsolutePath}). Verify the project root points directly at the folder containing app.js/server.js (not a parent folder), and that file exports the Express app (module.exports = app) without calling app.listen() itself.`,
        totalTests: 0,
        passed: 0,
        failed: 0,
        durationMs: 0,
        testResults: []
      };
    }

    for (const [filename, content] of Object.entries(testFiles)) {
      // Import path from the temp test dir back to the real app file
      const relativeImport = toPosixRelative(workDir, appAbsolutePath).replace(/\.js$/, '');
      const rewritten = content.replace(
        /require\('__APP_ENTRY__'\)/,
        `require('${relativeImport}')`
      );
      fs.writeFileSync(path.join(workDir, filename), rewritten);
    }

    const jestConfig = {
      testEnvironment: 'node',
      testMatch: ['**/*.test.js'],
      rootDir: workDir
    };
    fs.writeFileSync(path.join(workDir, 'jest.config.json'), JSON.stringify(jestConfig));

    const result = await execJest(workDir, projectRootDir);
    return result;
  } finally {
    // Best-effort cleanup; leave on disk if removal fails (non-fatal).
    fs.rm(workDir, { recursive: true, force: true }, () => {});
  }
}

function toPosixRelative(fromDir, toFile) {
  let rel = path.relative(fromDir, toFile);
  if (!rel.startsWith('.')) rel = `./${rel}`;
  return rel.split(path.sep).join('/');
}

/**
 * Resolve the Jest CLI script path without relying on a deep subpath import
 * like `require.resolve('jest/bin/jest.js')` — modern Jest versions restrict
 * their package.json "exports" field and block that path outright. Instead,
 * resolve Jest's *main* entry (always allowed, since it's the primary export),
 * walk up to that package's package.json, and read its declared "bin" path.
 */
function resolveJestBinPath() {
  const mainEntry = require.resolve('jest');
  let dir = path.dirname(mainEntry);
  while (!fs.existsSync(path.join(dir, 'package.json'))) {
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error('Could not locate the installed jest package.json while resolving its CLI binary.');
    }
    dir = parent;
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const binRelative = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.jest;
  if (!binRelative) {
    throw new Error('Installed jest package.json does not declare a "bin" entry.');
  }
  return path.join(dir, binRelative);
}

function execJest(workDir, cwdForNodeModules) {
  return new Promise((resolve) => {
    const start = Date.now();
    // Run jest from the target project's node_modules context so app dependencies resolve,
    // but point --config/--rootDir at our isolated temp dir holding only the generated tests.
    let jestBin;
    try {
      jestBin = resolveJestBinPath();
    } catch (err) {
      resolve({
        success: false,
        error: `Could not locate the Jest CLI: ${err.message}`,
        totalTests: 0,
        passed: 0,
        failed: 0,
        durationMs: Date.now() - start,
        testResults: []
      });
      return;
    }
    const child = spawn(
      process.execPath,
      [jestBin, '--config', path.join(workDir, 'jest.config.json'), '--json', '--runInBand'],
      { cwd: cwdForNodeModules, timeout: TEST_TIMEOUT_MS }
    );

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const killTimer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, TEST_TIMEOUT_MS);

    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));

    child.on('close', () => {
      clearTimeout(killTimer);
      const durationMs = Date.now() - start;

      if (timedOut) {
        resolve({
          success: false,
          error: `Test run exceeded ${TEST_TIMEOUT_MS}ms timeout and was terminated.`,
          totalTests: 0,
          passed: 0,
          failed: 0,
          durationMs,
          stdout,
          stderr,
          testResults: []
        });
        return;
      }

      try {
        const jsonStart = stdout.indexOf('{');
        const parsed = JSON.parse(stdout.slice(jsonStart));
        const testResults = [];
        const suiteFailures = [];

        for (const suite of parsed.testResults || []) {
          if ((suite.assertionResults || []).length === 0 && suite.message) {
            // The whole test FILE failed to load (e.g. a require() error) —
            // this is why numTotalTests can be 0 even though test code exists.
            suiteFailures.push({ file: suite.testFilePath || suite.name, message: suite.message });
          }
          for (const assertion of suite.assertionResults || []) {
            testResults.push({
              title: assertion.fullName || assertion.title,
              status: assertion.status,
              failureMessages: assertion.failureMessages || []
            });
          }
        }

        if (parsed.numTotalTests === 0 && suiteFailures.length > 0) {
          resolve({
            success: false,
            error: `${suiteFailures.length} test file(s) failed to load, so 0 tests actually ran. This is usually a require() path problem, not a test-logic problem. First failure:\n\n${suiteFailures[0].message}`,
            totalTests: 0,
            passed: 0,
            failed: 0,
            durationMs,
            stdout,
            stderr,
            suiteFailures,
            testResults: []
          });
          return;
        }

        resolve({
          success: true,
          totalTests: parsed.numTotalTests,
          passed: parsed.numPassedTests,
          failed: parsed.numFailedTests,
          durationMs,
          stdout,
          stderr,
          suiteFailures,
          testResults
        });
      } catch {
        resolve({
          success: false,
          error: 'Could not parse Jest output. Raw stderr included for debugging.',
          totalTests: 0,
          passed: 0,
          failed: 0,
          durationMs,
          stdout,
          stderr,
          testResults: []
        });
      }
    });

    child.on('error', (err) => {
      clearTimeout(killTimer);
      resolve({
        success: false,
        error: `Failed to start test process: ${err.message}`,
        totalTests: 0,
        passed: 0,
        failed: 0,
        durationMs: Date.now() - start,
        testResults: []
      });
    });
  });
}

module.exports = { runGeneratedTests };
