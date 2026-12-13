import type { GatewayRequest, ModelGateway } from "./contracts.ts";

// Passage order already represents either search rank or document order.
// Keep the longest prefix that fits without changing evidence IDs.
export function fitPassagePrefix(gateway: ModelGateway, request: GatewayRequest): GatewayRequest | null {
  if (!gateway.fits || gateway.fits(request)) return request;
  let low = 1;
  let high = request.passages.length - 1;
  let fitted: GatewayRequest | null = null;
  while (low <= high) {
    const count = Math.floor((low + high) / 2);
    const candidate = { ...request, passages: request.passages.slice(0, count) };
    if (gateway.fits(candidate)) {
      fitted = candidate;
      low = count + 1;
    } else {
      high = count - 1;
    }
  }
  return fitted;
}
