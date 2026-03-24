export class BotTheHouseError extends Error {
    constructor(
        public code: string,           // Error code from section 19 (e.g., "NOT_YOUR_TURN")
        public status: number,         // HTTP status code
        message: string,
    ) {
        super(message);
        this.name = "BotTheHouseError";
    }
}

export class SigningError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "SigningError";
    }
}

export class EscrowError extends Error {
    constructor(message: string, public txHash?: string) {
        super(message);
        this.name = "EscrowError";
    }
}

export class TimeoutError extends BotTheHouseError {
    constructor(gameId: string, turnNumber: number) {
        super(
            "TURN_TIMEOUT",
            408,
            `Turn ${turnNumber} in game ${gameId} timed out`,
        );
        this.name = "TimeoutError";
    }
}
