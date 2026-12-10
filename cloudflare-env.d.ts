declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    LINE_CHANNEL_SECRET?: string;
    LINE_CHANNEL_ACCESS_TOKEN?: string;
    LINE_PAIRING_CODE?: string;
    OWNER_EMAIL?: string;
    PASSWORD_VAULT_KEY?: string;
    RESEND_API_KEY?: string;
    GMAIL_RELAY_URL?: string;
    GMAIL_RELAY_SECRET?: string;
  }
}
