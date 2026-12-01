import type { Database as Generated } from "./generated/database.types.js";

type OrNull<T> = { [K in keyof T]: T[K] | null };

type NoArgs = Record<PropertyKey, never>;

type ServerArgs<Args> = Args extends NoArgs ? Args : OrNull<Args>;

type ServerReturns<Returns> = Returns extends undefined
  ? null
  : Returns extends readonly (infer Row)[]
    ? OrNull<Row>[]
    : Returns | null;

type ServerFunction<Fn> = {
  [K in keyof Fn]: K extends "Args"
    ? ServerArgs<Fn[K]>
    : K extends "Returns"
      ? ServerReturns<Fn[K]>
      : Fn[K];
};

type ServerSchema<Schema> = {
  [K in keyof Schema]: K extends "Functions"
    ? { [Name in keyof Schema[K]]: ServerFunction<Schema[K][Name]> }
    : Schema[K];
};

export type Database = { [Name in keyof Generated]: ServerSchema<Generated[Name]> };
