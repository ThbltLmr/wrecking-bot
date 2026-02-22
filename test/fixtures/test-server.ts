import type { Server } from 'node:http';
import express, { type Express } from 'express';

export function createTestApp(): Express {
  const app = express();
  app.use(express.urlencoded({ extended: true }));

  app.get('/', (_req, res) => {
    res.send(`
      <html><body>
        <h1>Test App</h1>
        <nav>
          <a href="/form">Form</a>
          <a href="/dashboard">Dashboard</a>
          <a href="/error-page">Error Page</a>
        </nav>
      </body></html>
    `);
  });

  app.get('/form', (_req, res) => {
    res.send(`
      <html><body>
        <h1>Test Form</h1>
        <form method="POST" action="/submit">
          <input name="email" type="email" placeholder="Email" />
          <input name="name" type="text" placeholder="Name" />
          <textarea name="message" placeholder="Message"></textarea>
          <button type="submit">Submit</button>
        </form>
      </body></html>
    `);
  });

  app.post('/submit', (req, res) => {
    if (req.body?.name?.includes('crash')) {
      return res.status(500).send('Internal Server Error');
    }
    if (req.body?.message?.length > 500) {
      return res.status(503).send('Service Unavailable');
    }
    res.send('<html><body><h1>Success</h1></body></html>');
  });

  app.get('/dashboard', (_req, res) => {
    res.send(`
      <html><body>
        <h1>Dashboard</h1>
        <button onclick="fetch('/api/data')">Load Data</button>
      </body></html>
    `);
  });

  app.get('/api/data', (_req, res) => {
    res.status(500).json({ error: 'Database connection failed' });
  });

  app.get('/error-page', (_req, res) => {
    res.status(500).send('<html><body><h1>Server Error</h1></body></html>');
  });

  app.use((_req, res) => {
    res.status(404).send('Not Found');
  });

  return app;
}

export async function startTestServer(): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  const app = createTestApp();
  return new Promise((resolve) => {
    const server: Server = app.listen(0, () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        url: `http://localhost:${port}`,
        close: () =>
          new Promise<void>((resolve) => server.close(() => resolve())),
      });
    });
  });
}
