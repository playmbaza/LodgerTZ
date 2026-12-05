// Structured JSON logging with request correlation.

export type LogLevel = "debug" | "info" | "warn" | "error";

export class Logger {
  constructor(
    private readonly component: string,
    private readonly requestId: string,
  ) {}

  private write(level: LogLevel, message: string, context: Record<string, unknown> = {}) {
    const payload = JSON.stringify({
      timestamp: new Date().toISOString(),
      level,
      component: this.component,
      request_id: this.requestId,
      message,
      ...context,
    });
    if (level === "error") console.error(payload);
    else if (level === "warn") console.warn(payload);
    else console.log(payload);
  }

  debug(message: string, context?: Record<string, unknown>) {
    this.write("debug", message, context);
  }

  info(message: string, context?: Record<string, unknown>) {
    this.write("info", message, context);
  }

  warn(message: string, context?: Record<string, unknown>) {
    this.write("warn", message, context);
  }

  error(message: string, context?: Record<string, unknown>) {
    this.write("error", message, context);
  }
}

export const newRequestId = (): string => crypto.randomUUID();

export const clientAddress = (request: Request): string =>
  request.headers.get("cf-connecting-ip") ??
  request.headers.get("x-real-ip") ??
  request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
  "unknown";
