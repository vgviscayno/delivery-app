import { TIME_ZONE } from "@courier/config";
import type { Database } from "./database.js";

type ServerClockRow = Database["public"]["Functions"]["server_clock"]["Returns"][number];

export interface ServerClock {
  readonly instant: Date;
  readonly localTime: string;
  readonly localDate: string;
  readonly timeZone: string;
}

export class ServerClockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ServerClockError";
  }
}

export function toServerClock(row: ServerClockRow): ServerClock {
  const timeZone = required(row.time_zone, "its time zone");
  if (timeZone !== TIME_ZONE) {
    throw new ServerClockError(
      `The server reports its time zone as ${timeZone}, not ${TIME_ZONE}.`,
    );
  }

  const reported = required(row.instant, "the instant");
  const instant = new Date(reported);
  if (Number.isNaN(instant.getTime())) {
    throw new ServerClockError(`The server reported an unreadable instant: ${reported}`);
  }

  return {
    instant,
    localTime: required(row.local_time, "the local time"),
    localDate: required(row.local_date, "the local date"),
    timeZone,
  };
}

function required<T>(value: T | null, what: string): T {
  if (value === null) throw new ServerClockError(`The server sent no value for ${what}.`);
  return value;
}
