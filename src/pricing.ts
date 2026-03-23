export function calculateJobPrice(
  agentCredits: number,
  creditToUsdRate: number,
  operatorMarkup: number
): string {
  const baseCostUSD = agentCredits * creditToUsdRate;
  const markup = baseCostUSD * operatorMarkup;
  const total = baseCostUSD + markup;
  // Round to 4 decimal places, minimum $0.01
  return Math.max(0.01, total).toFixed(4);
}

export function calculateTaskPrice(operatorMarkup: number): string {
  // Flat rate for task creation
  return '0.05';
}
