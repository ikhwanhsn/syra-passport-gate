import { baseUnitsToUsd, usdToBaseUnits } from '../money.js';
import { UpstreamBudgetError } from './adapter.js';

/**
 * Hard caps on what we pay Syra upstream. Reserves before signing, so parallel calls cannot overshoot.
 * In memory: a restart resets the day. The real backstop is keeping only a few dollars in the payer wallet.
 */
export class UpstreamBudget {
  private day = '';
  private spent = 0n;
  private freeSpent = 0n;
  private readonly maxPerCall: bigint;
  private readonly daily: bigint;

  constructor(
    maxUsdPerCall: string,
    dailyBudgetUsd: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.maxPerCall = usdToBaseUnits(maxUsdPerCall);
    this.daily = usdToBaseUnits(dailyBudgetUsd);
  }

  /** Throws instead of spending. The reservation counts as spent: once signed, a payment may settle. */
  reserve(amount: bigint, routeMax: bigint, free = false): void {
    this.roll();
    const cap = routeMax < this.maxPerCall ? routeMax : this.maxPerCall;
    if (amount > cap)
      throw new UpstreamBudgetError(`Upstream price $${baseUnitsToUsd(amount)} is over the cap $${baseUnitsToUsd(cap)}`);
    if (this.spent + amount > this.daily)
      throw new UpstreamBudgetError(`Daily upstream budget $${baseUnitsToUsd(this.daily)} is used up`);
    // Free calls may use at most half the day's budget, so they can never lock out paying agents.
    if (free && (this.freeSpent + amount) * 2n > this.daily)
      throw new UpstreamBudgetError('Daily upstream budget for free calls is used up');
    this.spent += amount;
    if (free) this.freeSpent += amount;
  }

  spentUsd(): string {
    this.roll();
    return baseUnitsToUsd(this.spent);
  }

  private roll(): void {
    const day = this.now().toISOString().slice(0, 10);
    if (day !== this.day) {
      this.day = day;
      this.spent = 0n;
      this.freeSpent = 0n;
    }
  }
}
