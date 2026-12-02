export const ELYSIUM_CHAIN_ID = 99901;
export const VOLUNTAS_DEFAULT_ORIGIN = "https://voluntas.trade";
export const BPS_DENOMINATOR = 10_000n;
export const HARD_MAX_FEE_BPS = 50;

export function parseTokenUnits(humanValue, decimals) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error(`Invalid token decimals: ${decimals}`);
  }
  const cleaned = String(humanValue).trim().replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error(`Invalid non-negative decimal token amount: "${humanValue}"`);
  }
  const [wholePart, fracPart = ""] = cleaned.split(".");
  if (fracPart.length > decimals) {
    throw new Error(
      `Amount "${humanValue}" exceeds maximum precision of ${decimals} decimals`
    );
  }
  const paddedFrac = fracPart.padEnd(decimals, "0");
  const combined = `${wholePart}${paddedFrac}`.replace(/^0+(?=\d)/, "");
  return BigInt(combined || "0");
}

export function formatTokenUnitsExact(rawValue, decimals) {
  const value = typeof rawValue === "string" ? BigInt(rawValue) : rawValue;
  if (decimals === 0) return value.toString();
  const str = value.toString().padStart(decimals + 1, "0");
  const whole = str.slice(0, str.length - decimals);
  const frac = str.slice(str.length - decimals).replace(/0+$/, "");
  return frac.length > 0 ? `${whole}.${frac}` : whole;
}

export function calculateEscrowFeeBreakdown({
  amountHuman,
  decimals = 6,
  feeBps = 20,
  mode = "from_gross",
}) {
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > HARD_MAX_FEE_BPS) {
    throw new Error(`feeBps (${feeBps}) must be an integer between 0 and ${HARD_MAX_FEE_BPS}`);
  }
  const inputRaw = parseTokenUnits(amountHuman, decimals);
  if (inputRaw <= 0n) {
    throw new Error("amountHuman must be strictly positive");
  }

  let grossRaw = inputRaw;
  if (mode === "for_seller_net" && feeBps > 0) {
    const keep = BPS_DENOMINATOR - BigInt(feeBps);
    let g = (inputRaw * BPS_DENOMINATOR + keep - 1n) / keep;
    while (g > 1n) {
      const prev = g - 1n;
      if (prev - (prev * BigInt(feeBps)) / BPS_DENOMINATOR >= inputRaw) {
        g = prev;
      } else {
        break;
      }
    }
    while (g - (g * BigInt(feeBps)) / BPS_DENOMINATOR < inputRaw) {
      g += 1n;
    }
    grossRaw = g;
  }

  const protocolFeeRaw = (grossRaw * BigInt(feeBps)) / BPS_DENOMINATOR;
  const sellerNetRaw = grossRaw - protocolFeeRaw;

  return {
    chainId: ELYSIUM_CHAIN_ID,
    network: "Elysium Mainnet",
    mode,
    decimals,
    feeBps,
    maxCapBps: HARD_MAX_FEE_BPS,
    grossQuoteRaw: grossRaw.toString(),
    grossQuoteHuman: formatTokenUnitsExact(grossRaw, decimals),
    protocolFeeRaw: protocolFeeRaw.toString(),
    protocolFeeHuman: formatTokenUnitsExact(protocolFeeRaw, decimals),
    sellerNetRaw: sellerNetRaw.toString(),
    sellerNetHuman: formatTokenUnitsExact(sellerNetRaw, decimals),
  };
}

export function buildRfqTicketLink({
  side = "SELL",
  baseSymbol = "HYPE",
  quoteSymbol = "USDC",
  quantity = "100",
  makerWallet,
  isPrivate = false,
  origin = VOLUNTAS_DEFAULT_ORIGIN,
}) {
  const qs = new URLSearchParams();
  qs.set("side", String(side).trim().toUpperCase() === "BUY" ? "BUY" : "SELL");
  qs.set("base", String(baseSymbol).trim().toUpperCase().replace(/^\$/, ""));
  qs.set("quote", String(quoteSymbol).trim().toUpperCase().replace(/^\$/, ""));
  qs.set("qty", String(quantity).replace(/,/g, "").trim());
  if (makerWallet && /^0x[a-fA-F0-9]{40}$/.test(String(makerWallet).trim())) {
    qs.set("maker", String(makerWallet).trim());
  }
  if (isPrivate) {
    qs.set("priv", "1");
  }
  return `${String(origin).replace(/\/+$/, "")}/rfq?${qs.toString()}`;
}
