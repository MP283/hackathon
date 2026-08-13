import algosdk from "algosdk";

export type TealValidationStatus = "validated" | "invalid" | "skipped";

export interface TealValidationResult {
  status: TealValidationStatus;
  validated: boolean;
  message: string;
  compiledHash?: string;
  version?: number;
}

function normalizeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * Validates TEAL by asking an Algod node to compile it.
 * This is static compilation/validation only; the program is never executed.
 */
export async function validateTeal(code: string): Promise<TealValidationResult> {
  if (!code.trim()) {
    return { status: "invalid", validated: false, message: "TEAL source is empty." };
  }

  if (!process.env.ALGOD_SERVER) {
    return {
      status: "skipped",
      validated: false,
      message: "ALGOD_SERVER is not configured; TEAL compilation validation was skipped.",
    };
  }

  try {
    const algod = new algosdk.Algodv2(
      process.env.ALGOD_TOKEN ?? "",
      process.env.ALGOD_SERVER ?? "https://testnet-api.algonode.cloud",
      process.env.ALGOD_PORT ? Number(process.env.ALGOD_PORT) : undefined,
    );
    const response = await algod.compile(code).do();
    return {
      status: "validated",
      validated: true,
      message: "Algod accepted and compiled the optimized TEAL source.",
      compiledHash: response.hash,
    };
  } catch (error) {
    return {
      status: "invalid",
      validated: false,
      message: `Algod rejected the optimized TEAL: ${normalizeError(error)}`,
    };
  }
}
