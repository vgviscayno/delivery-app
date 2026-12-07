import { z } from "zod";

export const TIME_ZONE = "Asia/Manila";

const backendEnvSchema = z.object({
  supabaseUrl: z.url("must be the Supabase project URL, e.g. http://127.0.0.1:54321"),
  supabaseAnonKey: z.string().min(1, "must be the project's anon key"),
});

export type BackendEnv = z.infer<typeof backendEnvSchema>;

export type BackendEnvPrefix = "VITE_" | "EXPO_PUBLIC_";

const VARIABLE_SUFFIXES = {
  supabaseUrl: "SUPABASE_URL",
  supabaseAnonKey: "SUPABASE_ANON_KEY",
} as const;

export class BackendEnvError extends Error {
  constructor(problems: readonly string[]) {
    super(
      [
        "The backend environment is not configured.",
        ...problems.map((problem) => `  - ${problem}`),
        "Copy .env.example to .env.local and fill it in, or run `pnpm db:start` and use the",
        "values the Supabase CLI prints.",
      ].join("\n"),
    );
    this.name = "BackendEnvError";
  }
}

export function readBackendEnv(
  source: Record<string, string | undefined>,
  prefix: BackendEnvPrefix,
): BackendEnv {
  const nameOf = (key: keyof typeof VARIABLE_SUFFIXES) =>
    `${prefix}${VARIABLE_SUFFIXES[key]}`;

  const result = backendEnvSchema.safeParse({
    supabaseUrl: source[nameOf("supabaseUrl")],
    supabaseAnonKey: source[nameOf("supabaseAnonKey")],
  });

  if (result.success) return result.data;

  const { fieldErrors } = z.flattenError(result.error);
  throw new BackendEnvError(
    backendEnvSchema
      .keyof()
      .options.flatMap((key) =>
        (fieldErrors[key] ?? []).map((message) => `${nameOf(key)}: ${message}`),
      ),
  );
}

export {
  fromMapCoordinate,
  type MapCoordinate,
  SHOP_CAMERA,
  toMapCoordinate,
} from "./map-coordinate.js";
export {
  MAP_STYLE,
  MAP_STYLE_JSON,
  type MapStyle,
  type MapStyleLayer,
  type MapStyleValue,
} from "./map-style.js";
export { type LatLng, SHOP_PIN } from "./shop-pin.js";
