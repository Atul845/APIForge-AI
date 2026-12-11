#!/usr/bin/env node
require('dotenv').config();
const path = require('path');
const fs = require('fs');
const { Command } = require('commander');
const chalk = require('chalk');
const yaml = require('js-yaml');

const { validateLocalProjectPath } = require('../../server/src/core/security');
const { analyzeProject } = require('../../server/src/core/analyzePipeline');
const { generateOpenApiSpec } = require('../../server/src/core/openapiGenerator');
const { generateTestFiles } = require('../../server/src/core/testGenerator');
const { enrichEndpoints } = require('../../server/src/core/llmService');

const program = new Command();

function step(label) {
  console.log(chalk.green('✓ ') + label);
}

function guessAppEntry(rootDir) {
  const candidates = ['app.js', 'server.js', 'index.js', path.join('src', 'app.js'), path.join('src', 'index.js')];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(rootDir, candidate))) return candidate;
  }
  return 'app.js';
}

async function runAnalyze(projectPath) {
  const rootDir = validateLocalProjectPath(projectPath);
  console.log(chalk.cyan(`Analyzing project at ${rootDir}...\n`));

  const analysis = analyzeProject(rootDir);
  step(`Scanning routes (${analysis.stats.filesScanned} files scanned)`);
  step(`Building endpoint map (${analysis.endpoints.length} endpoints found)`);
  if (analysis.stats.parseErrors.length > 0) {
    console.log(chalk.yellow(`⚠ ${analysis.stats.parseErrors.length} file(s) could not be parsed and were skipped:`));
    for (const pe of analysis.stats.parseErrors) {
      console.log(chalk.yellow(`   - ${pe.file}: ${pe.message}`));
    }
  }
  console.log('');
  for (const e of analysis.endpoints) {
    const flag = e.unresolvedMount ? chalk.red(' [unresolved mount]') : '';
    console.log(`  ${chalk.bold(e.method.padEnd(6))} ${e.path}${flag}`);
  }
  console.log('');
  return { rootDir, analysis };
}

async function runGenerateDocs(rootDir, analysis, { useLlm = true, outDir }) {
  let enrichment = null;
  if (useLlm) {
    try {
      const batch = analysis.endpoints.map((e) => ({
        method: e.method,
        path: e.path,
        controller: e.controller,
        schema: analysis.schemasByFile[e.file] || null
      }));
      enrichment = await enrichEndpoints(batch);
      step('Running AI analysis');
    } catch (err) {
      console.log(chalk.yellow(`⚠ AI analysis skipped: ${err.message}`));
    }
  }

  const openapi = generateOpenApiSpec({
    projectName: path.basename(rootDir),
    endpoints: analysis.endpoints,
    schemasByFile: analysis.schemasByFile,
    controllerResponsesByFile: analysis.controllerResponsesByFile,
    enrichment
  });

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'openapi.json'), JSON.stringify(openapi, null, 2));
  fs.writeFileSync(path.join(outDir, 'swagger.yaml'), yaml.dump(openapi));
  step('Generating OpenAPI specification');
  return openapi;
}

function runGenerateTests(rootDir, analysis, outDir) {
  const testFiles = generateTestFiles({
    endpoints: analysis.endpoints,
    schemasByFile: analysis.schemasByFile,
    appImportPath: path.relative(path.join(outDir, 'tests'), path.join(rootDir, guessAppEntry(rootDir))).replace(/\.js$/, '').split(path.sep).join('/')
  });
  const testsDir = path.join(outDir, 'tests');
  fs.mkdirSync(testsDir, { recursive: true });
  for (const [filename, content] of Object.entries(testFiles)) {
    fs.writeFileSync(path.join(testsDir, filename), content);
  }
  step('Generating Jest/Supertest tests');
  return testFiles;
}

program
  .name('api-doc-generator')
  .description('AI-Assisted API Documentation and Integration Test Generator CLI')
  .version('1.0.0');

program
  .command('analyze <projectPath>')
  .description('Scan an Express/Node.js project and detect routes, controllers, and schemas')
  .action(async (projectPath) => {
    try {
      await runAnalyze(projectPath);
    } catch (err) {
      console.error(chalk.red(`Error: ${err.message}`));
      process.exitCode = 1;
    }
  });

program
  .command('generate:docs <projectPath>')
  .option('-o, --out <dir>', 'output directory', './generated')
  .option('--no-llm', 'skip LLM enrichment, use static analysis only')
  .description('Generate OpenAPI/Swagger documentation for the analyzed project')
  .action(async (projectPath, opts) => {
    try {
      const { rootDir, analysis } = await runAnalyze(projectPath);
      await runGenerateDocs(rootDir, analysis, { useLlm: opts.llm, outDir: path.resolve(opts.out) });
      console.log(chalk.cyan(`\nGenerated:\n  ${path.resolve(opts.out)}/openapi.json\n  ${path.resolve(opts.out)}/swagger.yaml`));
    } catch (err) {
      console.error(chalk.red(`Error: ${err.message}`));
      process.exitCode = 1;
    }
  });

program
  .command('generate:tests <projectPath>')
  .option('-o, --out <dir>', 'output directory', './generated')
  .description('Generate Jest + Supertest integration tests for the analyzed project')
  .action(async (projectPath, opts) => {
    try {
      const { rootDir, analysis } = await runAnalyze(projectPath);
      runGenerateTests(rootDir, analysis, path.resolve(opts.out));
      console.log(chalk.cyan(`\nGenerated:\n  ${path.resolve(opts.out)}/tests/`));
    } catch (err) {
      console.error(chalk.red(`Error: ${err.message}`));
      process.exitCode = 1;
    }
  });

program
  .command('generate:all <projectPath>')
  .option('-o, --out <dir>', 'output directory', './generated')
  .option('--no-llm', 'skip LLM enrichment, use static analysis only')
  .description('Run analyze + generate:docs + generate:tests in sequence')
  .action(async (projectPath, opts) => {
    try {
      const { rootDir, analysis } = await runAnalyze(projectPath);
      const outDir = path.resolve(opts.out);
      await runGenerateDocs(rootDir, analysis, { useLlm: opts.llm, outDir });
      runGenerateTests(rootDir, analysis, outDir);
      console.log(chalk.cyan(`\nGenerated:\n  ${outDir}/openapi.json\n  ${outDir}/swagger.yaml\n  ${outDir}/tests/`));
    } catch (err) {
      console.error(chalk.red(`Error: ${err.message}`));
      process.exitCode = 1;
    }
  });

program.parse(process.argv);
