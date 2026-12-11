require('dotenv').config();
const express = require('express');
const cors = require('cors');
const projectsRouter = require('./routes/projects');

const app = express();
const PORT = process.env.PORT || 5000;
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

app.use(cors({ origin: CLIENT_URL }));
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    llmConfigured: Boolean(process.env.LLM_API_KEY),
    timestamp: new Date().toISOString()
  });
});

app.use('/api/projects', projectsRouter);

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  if (err.message && err.message.includes('File too large')) {
    return res.status(413).json({ error: 'Upload exceeds the 25MB size limit.' });
  }
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
  if (!process.env.LLM_API_KEY) {
    console.warn('⚠ LLM_API_KEY is not set. AI analysis will be unavailable until configured in server/.env');
  }
});

module.exports = app;
