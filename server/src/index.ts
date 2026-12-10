import dotenv from "dotenv";
import path from "node:path";
dotenv.config({ path: path.join(__dirname, "..", ".env") });

import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";

import "./db"; // ensures schema + folders exist before routes touch the db
import authRoutes from "./routes/auth";
import documentRoutes from "./routes/documents";
import chatRoutes from "./routes/chat";
import settingsRoutes from "./routes/settings";

const app = express();
const PORT = Number(process.env.PORT) || 4001;

app.use(
  cors({
    origin: process.env.WEB_ORIGIN || "http://localhost:3000",
    credentials: true,
  })
);
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    missingKeys: {
      openai: !process.env.OPENAI_API_KEY,
      anthropic: !process.env.ANTHROPIC_API_KEY,
    },
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api", chatRoutes);
app.use("/api/settings", settingsRoutes);

// Last-resort error handler — never leak stack traces to the client.
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[unhandled]", err);
  if (!res.headersSent) {
    res.status(500).json({ error: "Internal server error." });
  }
});

app.listen(PORT, () => {
  console.log(`API listening on http://localhost:${PORT}`);
  if (!process.env.OPENAI_API_KEY) {
    console.warn("WARNING: OPENAI_API_KEY not set — document uploads will fail at the embedding step.");
  }
  if (!process.env.ANTHROPIC_API_KEY && (process.env.LLM_PROVIDER || "anthropic") === "anthropic") {
    console.warn("WARNING: ANTHROPIC_API_KEY not set — chat answers will fail (set LLM_PROVIDER=openai to use GPT instead).");
  }
});
