import {
  PHILIPPINE_MOBILE_HINT,
  PHILIPPINE_PHONE_HINT,
  parsePhilippineMobile,
  parsePhilippinePhone,
} from "@courier/domain";
import { ApiError } from "./client.js";

export const INVALID_ACCOUNT_PHONE = "invalid_account_phone";
export const INVALID_ARRIVAL_CONTACT_PHONE = "invalid_arrival_contact_phone";

interface PhoneRule {
  readonly parse: (typed: string) => string | null;
  readonly code: string;
  readonly hint: string;
}

export const ACCOUNT_PHONE: PhoneRule = {
  parse: parsePhilippineMobile,
  code: INVALID_ACCOUNT_PHONE,
  hint: PHILIPPINE_MOBILE_HINT,
};

export const ARRIVAL_CONTACT_PHONE: PhoneRule = {
  parse: parsePhilippinePhone,
  code: INVALID_ARRIVAL_CONTACT_PHONE,
  hint: PHILIPPINE_PHONE_HINT,
};

export function toE164(operation: string, typed: string, rule: PhoneRule): string {
  const phone = rule.parse(typed);
  if (!phone) throw new ApiError(operation, { code: rule.code, message: rule.hint });
  return phone;
}
