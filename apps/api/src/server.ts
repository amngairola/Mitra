import { disconnectDatabase } from "@applyflow/database";
import { createApp } from "./app.js";
import { env, validateOAuthEnv } from "./config/env.js";

const oauthValidation = validateOAuthEnv({
  nodeEnv: env.NODE_ENV,
  googleClientId: env.GOOGLE_CLIENT_ID,
  googleClientSecret: env.GOOGLE_CLIENT_SECRET,
  gmailRedirectUri: env.GMAIL_OAUTH_REDIRECT_URI,
  gmailEncryptionKey: env.GMAIL_TOKEN_ENCRYPTION_KEY,
  frontendUrl: env.frontendUrl,
});

for (const warning of oauthValidation.warnings) {
  console.warn(`[startup.oauth] ${warning}`);
}

console.info(
  `[startup.config] env=${env.NODE_ENV} renderDetected=${Boolean(process.env.RENDER)} hfConfigured=${Boolean(env.HF_TOKEN)} geminiConfigured=${Boolean(env.GEMINI_API_KEY)}`,
);

if (process.env.RENDER && env.NODE_ENV !== "production") {
  console.warn(
    "[startup.config] WARNING: Running on Render with NODE_ENV != 'production'. Set NODE_ENV=production in Render Environment Variables.",
  );
}

console.info(
  `[startup.oauth] env=${env.NODE_ENV} gmailRedirectUri=${env.GMAIL_OAUTH_REDIRECT_URI || "(unset)"} valid=${oauthValidation.valid}`,
);

if (!oauthValidation.valid) {
  for (const err of oauthValidation.errors) {
    console.error(`[startup.oauth] ${err}`);
  }
  if (env.NODE_ENV === "production") {
    process.exit(1);
  }
}

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(`ApplyFlow API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`Received ${signal}. Closing server gracefully...`);
  server.close(async () => {
    await disconnectDatabase();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
