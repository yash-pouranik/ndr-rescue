/**
 * Unit economics for NDR rescue (INR).
 * Ritu's pilot target: <= INR 10 per rescued shipment.
 * Each prevented RTO saves the brand INR 150-200 in two-way freight (midpoint INR 175).
 */
export const COST_RATES_INR = {
  whatsappTemplate: 0.78, // Meta India utility conversation template (24h window)
  whatsappSessionReply: 0.0, // Free within Meta's open 24h customer service window
  infraPerConversation: 0.12, // Compute + DB amortized per NDR conversation
  voiceFallbackPerCall: 1.8, // Outbound IVR call (~30s Exotel/Twilio India rate)
  // LLM rates (only charged when optional LLM fallback is enabled; gpt-6-luna default)
  llmInputPer1kTokens: 0.0085, // ~$0.10 / 1M tokens -> INR ~8.5/1M
  llmOutputPer1kTokens: 0.0425, // ~$0.50 / 1M tokens -> INR ~42.5/1M
  rtoSavedMidpoint: 175,
  targetCostPerRescued: 10,
} as const;

export interface CostInput {
  conversations: number;
  rescued: number;
  voiceCalls: number;
  llmInputTokens?: number;
  llmOutputTokens?: number;
}

export interface CostBreakdown {
  whatsappInr: number;
  infraInr: number;
  voiceInr: number;
  llmInr: number;
  totalInr: number;
  costPerRescuedInr: number;
  targetThresholdInr: number;
  withinTarget: boolean;
  estimatedRtoSavedInr: number;
  netValueInr: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function estimateCost(input: CostInput): CostBreakdown {
  const whatsappInr = r2(input.conversations * COST_RATES_INR.whatsappTemplate);
  const infraInr = r2(input.conversations * COST_RATES_INR.infraPerConversation);
  const voiceInr = r2(input.voiceCalls * COST_RATES_INR.voiceFallbackPerCall);
  const llmInr = r2(
    ((input.llmInputTokens ?? 0) / 1000) * COST_RATES_INR.llmInputPer1kTokens +
      ((input.llmOutputTokens ?? 0) / 1000) * COST_RATES_INR.llmOutputPer1kTokens,
  );
  const totalInr = r2(whatsappInr + infraInr + voiceInr + llmInr);
  const costPerRescuedInr = input.rescued > 0 ? r2(totalInr / input.rescued) : 0;
  const estimatedRtoSavedInr = r2(input.rescued * COST_RATES_INR.rtoSavedMidpoint);
  const netValueInr = r2(estimatedRtoSavedInr - totalInr);
  return {
    whatsappInr,
    infraInr,
    voiceInr,
    llmInr,
    totalInr,
    costPerRescuedInr,
    targetThresholdInr: COST_RATES_INR.targetCostPerRescued,
    withinTarget: input.rescued === 0 ? true : costPerRescuedInr <= COST_RATES_INR.targetCostPerRescued,
    estimatedRtoSavedInr,
    netValueInr,
  };
}
