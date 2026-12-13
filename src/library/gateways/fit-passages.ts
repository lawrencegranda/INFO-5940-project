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

// Subdivide a request in passage order. Fragments of one stored passage keep
// its evidence ID, so a caller can still validate and display the source.
export function splitPassagesToFit(
  gateway: ModelGateway,
  request: GatewayRequest,
  maxRequests: number,
): GatewayRequest[] | null {
  const ready: GatewayRequest[] = [];
  const pending = [request];
  while (pending.length > 0) {
    if (pending.length + ready.length > maxRequests) return null;
    const next = pending.pop()!;
    if (!gateway.fits || gateway.fits(next)) {
      ready.push(next);
      continue;
    }
    if (next.passages.length > 1) {
      const middle = Math.ceil(next.passages.length / 2);
      pending.push({ ...next, passages: next.passages.slice(middle) }, { ...next, passages: next.passages.slice(0, middle) });
      continue;
    }
    const [passage] = next.passages;
    if (!passage) return null;
    const characters = Array.from(passage.text);
    if (characters.length < 2) return null;
    const middle = Math.ceil(characters.length / 2);
    pending.push(
      { ...next, passages: [{ ...passage, text: characters.slice(middle).join("") }] },
      { ...next, passages: [{ ...passage, text: characters.slice(0, middle).join("") }] },
    );
  }
  return ready;
}
