export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFormat = "pretty" | "json";

const LEVEL_ORDER: Record<LogLevel, number> = {
    debug: 0,
    info: 1,
    warn: 2,
    error: 3,
};

// ANSI color codes
const COLORS: Record<LogLevel, string> = {
    debug: "\x1b[36m",  // cyan
    info: "\x1b[32m",   // green
    warn: "\x1b[33m",   // yellow
    error: "\x1b[31m",  // red
};
const RESET = "\x1b[0m";
const DIM = "\x1b[2m";
const BOLD = "\x1b[1m";

export class Logger {
    private level: LogLevel;
    private format: LogFormat;
    private prefix: string;

    constructor(config: { level: LogLevel; format: LogFormat; prefix?: string }) {
        this.level = config.level;
        this.format = config.format;
        this.prefix = config.prefix ?? "";
    }

    debug(message: string, data?: Record<string, unknown>): void {
        this.log("debug", message, data);
    }

    info(message: string, data?: Record<string, unknown>): void {
        this.log("info", message, data);
    }

    warn(message: string, data?: Record<string, unknown>): void {
        this.log("warn", message, data);
    }

    error(message: string, data?: Record<string, unknown>): void {
        this.log("error", message, data);
    }

    private log(level: LogLevel, message: string, data?: Record<string, unknown>): void {
        if (LEVEL_ORDER[level] < LEVEL_ORDER[this.level]) return;

        const timestamp = new Date().toISOString();

        if (this.format === "json") {
            const entry: Record<string, unknown> = {
                timestamp,
                level,
                message,
            };
            if (this.prefix) entry.prefix = this.prefix;
            if (data && Object.keys(data).length > 0) entry.data = data;
            process.stdout.write(JSON.stringify(entry) + "\n");
        } else {
            // Pretty format with ANSI colors
            const color = COLORS[level];
            const levelStr = `${BOLD}${color}[${level.toUpperCase().padEnd(5)}]${RESET}`;
            const ts = `${DIM}[${timestamp}]${RESET}`;
            const prefixStr = this.prefix ? ` ${DIM}[${this.prefix}]${RESET}` : "";
            const dataStr =
                data && Object.keys(data).length > 0
                    ? ` ${DIM}${JSON.stringify(data)}${RESET}`
                    : "";
            process.stdout.write(`${ts} ${levelStr}${prefixStr} ${message}${dataStr}\n`);
        }
    }
}
