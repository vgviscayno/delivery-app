import type { Database } from "@courier/domain";
import { ApiError, type CourierClient } from "./client.js";
import { ACCOUNT_PHONE, toE164 } from "./phone-rules.js";
import { type RpcName, required } from "./required.js";

export const EMAIL_CONFIRMATION_REQUIRED = "email_confirmation_required";
export const INVALID_EMAIL = "invalid_email";

const SIGN_UP = "sign_up";
const SIGN_IN = "sign_in";
const CUSTOMER_ACCOUNT = "customer_account";
const UPDATE_ACCOUNT_PHONE = "update_account_phone";

const REFUSED = "42501";

type AccountRow = Database["public"]["Functions"]["customer_account"]["Returns"][number];

export interface CustomerCredentials {
  readonly email: string;
  readonly password: string;
}

export interface CustomerSignUp extends CustomerCredentials {
  readonly accountPhone: string;
}

export interface CustomerAccount {
  readonly id: string;
  readonly email: string;
  readonly accountPhone: string;
}

export type CustomerAccess =
  | { readonly status: "signed-out" }
  | { readonly status: "customer"; readonly account: CustomerAccount }
  | { readonly status: "refused" };

export async function signUpAsCustomer(
  client: CourierClient,
  { email, password, accountPhone }: CustomerSignUp,
): Promise<CustomerAccess> {
  const phone = toE164(SIGN_UP, accountPhone, ACCOUNT_PHONE);

  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: { data: { account_phone: phone } },
  });
  if (error?.code === "validation_failed") {
    throw new ApiError(SIGN_UP, { ...error, code: INVALID_EMAIL });
  }
  if (error) throw new ApiError(SIGN_UP, error);
  if (!data.session) {
    throw new ApiError(SIGN_UP, {
      code: EMAIL_CONFIRMATION_REQUIRED,
      message: "Confirm your email, then sign in.",
    });
  }

  return askAsCustomer(client);
}

export async function signInAsCustomer(
  client: CourierClient,
  credentials: CustomerCredentials,
): Promise<CustomerAccess> {
  const { error } = await client.auth.signInWithPassword(credentials);
  if (error) throw new ApiError(SIGN_IN, error);

  return askAsCustomer(client);
}

export async function resumeCustomerSession(
  client: CourierClient,
): Promise<CustomerAccess> {
  const { data } = await client.auth.getSession();
  if (!data.session) return { status: "signed-out" };

  return askAsCustomer(client);
}

export async function updateAccountPhone(
  client: CourierClient,
  accountPhone: string,
): Promise<CustomerAccount> {
  const phone = toE164(UPDATE_ACCOUNT_PHONE, accountPhone, ACCOUNT_PHONE);

  const { data, error } = await client.rpc(UPDATE_ACCOUNT_PHONE, { phone });
  const row = data?.[0];
  if (error || !row) {
    throw new ApiError(
      UPDATE_ACCOUNT_PHONE,
      error ?? { message: "the server returned no Account" },
    );
  }
  return toAccount(UPDATE_ACCOUNT_PHONE, row);
}

export async function signOutAsCustomer(client: CourierClient): Promise<void> {
  const ended = await client.auth.signOut({ scope: "global" });
  if (ended.error) await client.auth.signOut({ scope: "local" });
}

async function askAsCustomer(client: CourierClient): Promise<CustomerAccess> {
  const { data, error } = await client.rpc(CUSTOMER_ACCOUNT);

  if (error?.code === REFUSED) {
    await client.auth.signOut({ scope: "local" });
    return { status: "refused" };
  }

  try {
    const row = data?.[0];
    if (error || !row) {
      throw new ApiError(
        CUSTOMER_ACCOUNT,
        error ?? { message: "the server returned no Account" },
      );
    }
    return { status: "customer", account: toAccount(CUSTOMER_ACCOUNT, row) };
  } catch (failure) {
    await client.auth.signOut({ scope: "local" });
    throw failure;
  }
}

function toAccount(operation: RpcName, row: AccountRow): CustomerAccount {
  const id = required(operation, row.id, "an Account's id");
  return {
    id,
    email: required(operation, row.email, `the email of Account ${id}`),
    accountPhone: required(
      operation,
      row.account_phone,
      `the Account phone of Account ${id}`,
    ),
  };
}
