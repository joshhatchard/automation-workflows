import type { AiEvent, AiProvider, AiRequest, ProviderId, ProviderStatus } from '@shared/types'

/** Placeholder until the AI workstream lands the real adapter. */
export class StubProvider implements AiProvider {
  constructor(
    readonly id: ProviderId,
    readonly label: string
  ) {}
  async detect(): Promise<ProviderStatus> {
    return { id: this.id, label: this.label, available: false, reason: 'Not built yet' }
  }
  async *run(_req: AiRequest): AsyncIterable<AiEvent> {
    yield { type: 'error', message: `${this.label} isn't connected yet.` }
  }
}
