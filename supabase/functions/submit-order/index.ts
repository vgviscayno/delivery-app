import { createClient } from "npm:@supabase/supabase-js@2.58.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const REFUSED = "PT403";
const NOT_FOUND = "P0002";
const PRICE_TYPES = ["per_unit", "per_weight"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};

interface Submission {
  idempotency_key: string;
  address_id: string;
  lines: {
    product_id: string;
    price_type: string;
    amount: number;
    rate_centavos: number;
  }[];
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (request.method !== "POST") return reply(405, { error: "POST only" });

  const customer = await activeCustomer(request);
  if (customer instanceof Response) return customer;

  const submission = await readSubmission(request);
  if ("error" in submission) return reply(400, submission);

  return place(customer, submission);
});

async function activeCustomer(request: Request): Promise<string | Response> {
  const caller = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { authorization: request.headers.get("authorization") ?? "" } },
    auth: { persistSession: false },
  });
  const { data, error } = await caller.rpc("customer_account");
  if (error?.code === REFUSED) {
    return reply(403, {
      code: REFUSED,
      error: "only an active customer may place Orders",
    });
  }
  if (error) return reply(500, { error: error.message });
  const id = data?.[0]?.id;
  return typeof id === "string" ? id : reply(401, { error: "no customer is signed in" });
}

async function readSubmission(request: Request): Promise<Submission | { error: string }> {
  const body = await request.json().catch(() => null);
  if (!isUuid(body?.idempotency_key)) return { error: "an idempotency key is required" };
  if (!isUuid(body?.address_id)) return { error: "an Address is required" };
  if (!Array.isArray(body?.lines) || body.lines.length === 0) {
    return { error: "an Order needs at least one line" };
  }
  const lines = body.lines.filter(
    (line: Record<string, unknown>) =>
      isUuid(line?.product_id) &&
      PRICE_TYPES.some((type) => type === line?.price_type) &&
      isPositiveWhole(line?.amount) &&
      isPositiveWhole(line?.rate_centavos),
  );
  if (lines.length !== body.lines.length) {
    return {
      error:
        "every line needs a Product, its price type, a whole amount and the rate shown",
    };
  }
  return {
    idempotency_key: body.idempotency_key,
    address_id: body.address_id,
    lines: lines.map((line: Submission["lines"][number]) => ({
      product_id: line.product_id,
      price_type: line.price_type,
      amount: line.amount,
      rate_centavos: line.rate_centavos,
    })),
  };
}

async function place(customerId: string, submission: Submission): Promise<Response> {
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
  const { data, error } = await admin.rpc("submit_order", {
    customer_id: customerId,
    ...submission,
  });
  if (error?.code === NOT_FOUND) return reply(404, { error: error.message });
  if (error) return reply(500, { error: error.message });
  return reply(200, data);
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

function isPositiveWhole(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json" },
  });
}
