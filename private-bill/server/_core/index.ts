import "dotenv/config";
import express from "express";
import { createServer } from "http";
import net from "net";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer() {
  const app = express();
  const server = createServer(app);
  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  registerStorageProxy(app);
  registerOAuthRoutes(app);
  app.get("/api/private-bill/rates", async (_req, res) => {
    try {
      const response = await fetch("https://api.coinbase.com/v2/exchange-rates?currency=ZEC", {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        res.status(502).json({ error: "Live ZEC pricing is temporarily unavailable." });
        return;
      }
      const payload = await response.json() as { data?: { rates?: Record<string, string> } };
      const rates = payload.data?.rates;
      if (!rates?.NGN || !rates?.GHS) {
        res.status(502).json({ error: "Live ZEC rates are incomplete." });
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      res.json({ rates: { NGN: Number(rates.NGN), GHS: Number(rates.GHS) }, updatedAt: new Date().toISOString() });
    } catch {
      res.status(502).json({ error: "Live ZEC pricing is temporarily unavailable." });
    }
  });
  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const preferredPort = parseInt(process.env.PORT || "3000");
  const port = await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  server.listen(port, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}

startServer().catch(console.error);
