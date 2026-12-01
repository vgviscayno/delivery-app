import type { Database } from "@courier/domain";
import { ApiError } from "./client.js";

export type RpcName = keyof Database["public"]["Functions"];

export function required<T>(operation: RpcName, value: T | null, what: string): T {
  if (value === null) {
    throw new ApiError(operation, { message: `the server sent no value for ${what}` });
  }
  return value;
}
