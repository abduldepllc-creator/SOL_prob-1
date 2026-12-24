import { FormAlert, FormField, fieldA11y } from "@/components/forms/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { PeakHoursInfo } from "@/data/reference/peak-hours";
import type { MeteringMode } from "@/domain/connections/types";
import type { RawChange, SimErrors, SimField, SimUnits, StartScenario } from "@/domain/simulator/simulate";
import { formatDate } from "@/lib/utils/format";
import { formatRupees } from "@/lib/utils/money";
import { monthLabel } from "@/lib/utils/usage-format";
import { SyntheticBadge } from "@/modules/estimates/synthetic-banner";
import type { ScenarioMoney, SimulationResult, StartPoint } from "@/services/simulator-service";

/**
 * Usage simulator screens (Phase 4B). The change form is a plain GET form:
 * nothing is saved, the typed values live only in the page address.
 */

export const SCENARIO_LABELS: Record<StartScenario, string> = { low: "Low", likely: "Likely", high: "High", bill: "Bill" };

/** Plain number of units: 238, 238.5, 0.01. */
export const units = (v: string) => v.replace(/^-/, "").replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
const unitsText = (u: SimUnits) => (u.kind === "total" ? units(u.total) : `peak ${units(u.peak)} + off-peak ${units(u.offPeak)}`);

/** The query keys the form sends (RawChange), now and after ("2"). */
export const RAW_KEYS = [
  "name",
  "quantity",
  "watts",
  "fullPowerPercent",
  "hours",
  "peak",
  "offPeak",
  "days",
  "quantity2",
  "watts2",
  "fullPowerPercent2",
  "hours2",
  "peak2",
  "offPeak2",
  "days2",
] as const satisfies readonly (keyof RawChange)[];

/** Input id of a field (now: "watts", after: "watts2"). */
const inputId = (field: SimField) => {
  const [side, key] = field.split(".");
  return key ? `${key}${side === "after" ? "2" : ""}` : side;
};

export function StartCard({ start, synthetic }: { start: StartPoint; synthetic: boolean }) {
  const figures = start.figures;
  return (
    <Card className="shadow-card" data-testid="sim-start">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base font-semibold">Starting point</CardTitle>
          {synthetic ? <SyntheticBadge /> : null}
        </div>
        <CardDescription>
          {start.source === "forecast" ? (
            <>
              This cycle’s forecast, {formatDate(start.period!.start)} to {formatDate(start.period!.end)} ({start.maxDays} days), billed in{" "}
              {monthLabel(start.billingMonth)}.
            </>
          ) : (
            <>
              Your {monthLabel(start.bill!.billingMonth)} bill
              {start.period ? (
                <>
                  , {formatDate(start.period.start)} to {formatDate(start.period.end)} ({start.maxDays} days)
                </>
              ) : null}
              . {start.whyBill}
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-3 gap-2 text-sm">
          {figures.map((f) => (
            <div key={f.scenario} className="rounded-lg border p-2.5">
              <dt className="text-xs text-muted-foreground">{f.scenario === "bill" ? "Units on the bill" : SCENARIO_LABELS[f.scenario]}</dt>
              <dd className="numeric font-semibold">{unitsText(f.units)}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

function NumberField({
  id,
  label,
  value,
  error,
  hint,
  placeholder,
  inputMode = "numeric",
}: {
  id: string;
  label: string;
  value: string | undefined;
  error?: string;
  hint?: React.ReactNode;
  placeholder?: string;
  inputMode?: "numeric" | "decimal";
}) {
  return (
    <FormField id={id} label={label} error={error} hint={hint}>
      <Input name={id} defaultValue={value ?? ""} inputMode={inputMode} placeholder={placeholder} autoComplete="off" {...fieldA11y(id, error, Boolean(hint))} />
    </FormField>
  );
}

function UseFields({ side, raw, errors, meteringMode, maxDays }: { side: "now" | "after"; raw: RawChange; errors: SimErrors; meteringMode: MeteringMode; maxDays: number }) {
  const s = side === "now" ? "" : "2";
  const err = (key: string) => errors[`${side}.${key}` as SimField];
  const v = (key: string) => raw[`${key}${s}` as keyof RawChange];
  const same = side === "after" ? "same" : undefined;
  return (
    <div className="grid grid-cols-2 gap-3">
      <NumberField id={`quantity${s}`} label="How many" value={v("quantity")} error={err("quantity")} placeholder={same} />
      <NumberField
        id={`watts${s}`}
        label="Watts (each)"
        value={v("watts")}
        error={err("watts")}
        placeholder={same}
        hint={side === "now" ? "From the label or manual." : undefined}
      />
      {meteringMode === "time_of_use" ? (
        <>
          <NumberField id={`peak${s}`} label="Peak hours a day" value={v("peak")} error={err("peak")} placeholder={same} inputMode="decimal" />
          <NumberField id={`offPeak${s}`} label="Off-peak hours a day" value={v("offPeak")} error={err("offPeak")} placeholder={same} inputMode="decimal" />
        </>
      ) : (
        <NumberField id={`hours${s}`} label="Hours a day" value={v("hours")} error={err("hours")} placeholder={same} inputMode="decimal" />
      )}
      <NumberField id={`days${s}`} label={`Days (up to ${maxDays})`} value={v("days")} error={err("days")} placeholder={same} />
      <NumberField
        id={`fullPowerPercent${s}`}
        label="Time at full power (%)"
        value={v("fullPowerPercent")}
        error={err("fullPowerPercent")}
        placeholder={side === "now" ? "100" : same}
      />
    </div>
  );
}

/** The provider's peak hours, next to the hours boxes. Information only: no advice. */
function PeakHoursNote({ info }: { info: PeakHoursInfo | null }) {
  return (
    <div className="rounded-lg border bg-muted/40 p-3 text-[0.8125rem]" data-testid="sim-peak-hours">
      {info ? (
        <>
          <p className="font-medium">Your provider’s peak hours</p>
          <ul className="mt-1 space-y-0.5">
            {info.periods.map((p) => (
              <li key={p.months}>
                {p.months}: {p.hours}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-muted-foreground">
            Off-peak is the rest of the day. {info.note ? `${info.note} ` : ""}Source: {info.source}. For information only; check your bill.
          </p>
        </>
      ) : (
        <p className="text-muted-foreground">BijliWise has no sourced peak hours for your provider. Check your bill.</p>
      )}
    </div>
  );
}

export function ChangeForm({
  connectionId,
  start,
  raw,
  errors,
  peakHours,
}: {
  connectionId: string;
  start: StartPoint;
  raw: RawChange;
  errors: SimErrors;
  peakHours: PeakHoursInfo | null;
}) {
  const fieldErrors = Object.keys(errors).length;
  return (
    <Card className="shadow-card">
      <CardHeader>
        <CardTitle className="text-base font-semibold">Try a change</CardTitle>
        <CardDescription>
          Pick one appliance and say how you use it now, then what you would change. Type the watts from the appliance’s label or manual: BijliWise
          has no checked list of typical watts, so it does not guess them.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form method="get" action="/simulator" className="space-y-5" aria-label="Try a change" noValidate>
          <input type="hidden" name="connection" value={connectionId} />
          <input type="hidden" name="go" value="1" />
          {errors.now ? <FormAlert message={errors.now} /> : null}
          {fieldErrors && !errors.now ? <FormAlert message="Please check the values marked below." /> : null}
          <FormField id="name" label="Appliance" optional error={errors.name}>
            <Input name="name" defaultValue={raw.name ?? ""} placeholder="e.g. AC, fan, fridge" maxLength={40} {...fieldA11y(inputId("name"), errors.name)} />
          </FormField>
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">Now</legend>
            {start.meteringMode === "time_of_use" ? <PeakHoursNote info={peakHours} /> : null}
            <UseFields side="now" raw={raw} errors={errors} meteringMode={start.meteringMode} maxDays={start.maxDays} />
          </fieldset>
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">After the change</legend>
            <p className="text-[0.8125rem] text-muted-foreground">Change only what is different. A blank box keeps the value from “Now”. Use 0 to switch it off.</p>
            <UseFields side="after" raw={raw} errors={errors} meteringMode={start.meteringMode} maxDays={start.maxDays} />
          </fieldset>
          <details className="rounded-lg border bg-muted/40 p-3 text-[0.8125rem]">
            <summary className="cursor-pointer font-medium">What is “time at full power”?</summary>
            <div className="mt-2 space-y-2 text-muted-foreground">
              <p>
                Some appliances do not run at full power all the time. A fridge switches on and off by itself to stay cold, and an inverter AC slows
                down once the room is cool. So they use less than watts × hours.
              </p>
              <p>
                100% means full power for all the hours you typed: the most it could use. If you know it runs less, lower it. BijliWise does not
                know the right figure for your appliance and does not guess one.
              </p>
              {start.meteringMode === "time_of_use" ? (
                <p>Your meter is time-of-use, so type peak and off-peak hours separately. Together they cannot be more than 24 a day.</p>
              ) : null}
            </div>
          </details>
          <Button type="submit" className="w-full sm:w-auto">
            Show the change
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function changeText(change: string) {
  const n = Number(change);
  if (n === 0) return "no change";
  return `${n < 0 ? "−" : "+"}${units(change)}`;
}

function moneyCell(m: ScenarioMoney) {
  if (m.status !== "rupees") return null;
  return m.versions;
}

export function SimulationResultView({ result, synthetic, name }: { result: SimulationResult; synthetic: boolean; name: string }) {
  const s = result.simulation;
  const multi = s.scenarios.length > 1;
  return (
    <section aria-labelledby="sim-result" className="space-y-4" data-testid="sim-result">
      <h2 id="sim-result" className="text-base font-semibold">
        Estimated result
      </h2>
      <Card className="shadow-card">
        <CardHeader>
          <CardTitle className="text-base font-semibold">Units</CardTitle>
          <CardDescription>
            {name}: {unitsText(s.applianceNow)} units now, {unitsText(s.applianceAfter)} after the change ({Number(s.changeTotal) === 0 ? "the same total units" : `${changeText(s.changeTotal)} units`}).
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm" aria-label="Units before and after the change">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th scope="col" className="py-1.5 pr-2 font-medium">
                  {multi ? "Forecast" : "Starting point"}
                </th>
                <th scope="col" className="py-1.5 pr-2 text-right font-medium">
                  Before
                </th>
                <th scope="col" className="py-1.5 pr-2 text-right font-medium">
                  After
                </th>
                <th scope="col" className="py-1.5 text-right font-medium">
                  Change
                </th>
              </tr>
            </thead>
            <tbody>
              {s.scenarios.map((x) => (
                <tr key={x.scenario} className="border-b last:border-0" data-testid={`sim-units-${x.scenario}`}>
                  <th scope="row" className="py-2 pr-2 text-left font-medium">
                    {x.scenario === "bill" ? "Bill" : SCENARIO_LABELS[x.scenario]}
                  </th>
                  <td className="numeric py-2 pr-2 text-right">{unitsText(x.before)}</td>
                  <td className="numeric py-2 pr-2 text-right">{unitsText(x.after)}</td>
                  <td className="numeric py-2 text-right">{changeText(x.changeTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {result.crossings.length || result.notes.length ? (
        <Card className="shadow-card border-amber-300/70" data-testid="sim-notes">
          <CardHeader>
            <CardTitle className="text-base font-semibold">Slab limits and status</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-1.5 pl-5 text-sm">
              {result.crossings.map((c) => (
                <li key={`${c.scenario}-${c.limit}`} data-testid="sim-crossing">
                  {multi ? <span className="font-medium">{SCENARIO_LABELS[c.scenario]}: </span> : null}
                  {c.text}
                </li>
              ))}
              {result.notes.map((n) => (
                <li key={n} data-testid="sim-status-note">
                  {n}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card className="shadow-card" data-testid="sim-money">
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base font-semibold">Estimated charges before taxes</CardTitle>
            {synthetic ? <SyntheticBadge /> : null}
          </div>
          <CardDescription>
            The full estimate before the change minus the full estimate after it, worked out with the same tariff rules (not units × a rate: a
            different slab can change every unit’s price). Taxes are not in these figures. Estimates only, not guaranteed savings and not a bill
            total; see “Not included”.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {result.money.map((m) => {
            const versions = moneyCell(m);
            const label = m.scenario === "bill" ? "Bill" : SCENARIO_LABELS[m.scenario];
            if (!versions) {
              return (
                <div key={m.scenario} className="rounded-lg border bg-muted/40 p-3 text-sm" data-testid={`sim-units-only-${m.scenario}`}>
                  <p className="font-medium">{label}: units only</p>
                  <p className="text-muted-foreground">{m.status === "units_only" ? m.reason : null}</p>
                </div>
              );
            }
            return versions.map((v) => {
              const at = v.atLeast ? "at least " : "";
              const lower = v.savingPaisa > 0;
              return (
                <div key={`${m.scenario}-${v.code}`} className="rounded-lg border p-3 text-sm" data-testid={`sim-money-${m.scenario}`}>
                  <p className="font-medium">
                    {label}
                    {versions.length > 1 ? ` · ${v.code}` : ""}
                  </p>
                  <dl className="mt-1 grid grid-cols-3 gap-2">
                    <div>
                      <dt className="text-xs text-muted-foreground">Before</dt>
                      <dd className="numeric">
                        {at}
                        {formatRupees(v.beforePaisa)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">After</dt>
                      <dd className="numeric">
                        {at}
                        {formatRupees(v.afterPaisa)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Change</dt>
                      <dd className="numeric font-semibold" data-testid={`sim-change-${m.scenario}`}>
                        {v.savingPaisa === 0 ? "no change" : `${formatRupees(Math.abs(v.savingPaisa))} ${lower ? "lower" : "higher"}`}
                      </dd>
                    </div>
                  </dl>
                  {v.carriedForward ? (
                    <p className="mt-1.5 text-xs text-muted-foreground" data-testid="sim-carried-forward">
                      This period is longer than a month, so the estimate bills a month’s share of the units and expects the rest on the next bill
                      (the same rule as the estimate page). The change shown is for this bill’s share.
                    </p>
                  ) : null}
                  {v.atLeast ? (
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      “At least” is about the two bill totals only: the fixed charge depends on your MDI (maximum demand), which is not
                      known, so each total could be higher. That charge is the same before and after, so the change is the difference
                      between the two totals.
                    </p>
                  ) : null}
                </div>
              );
            });
          })}
        </CardContent>
      </Card>

      {result.notIncluded.length ? (
        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-base font-semibold">Not included</CardTitle>
            <CardDescription>These are not in the estimates above, before or after.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {result.notIncluded.map((i) => (
                <li key={i.code} className="py-2">
                  <p className="font-medium">{i.label}</p>
                  <p className="text-muted-foreground">{i.reason}</p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </section>
  );
}

export function SimulatorMethod() {
  return (
    <Card className="shadow-card">
      <CardHeader>
        <CardTitle className="text-base font-semibold">How it works</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm text-muted-foreground">
        <p>Units of one appliance = how many × watts × time at full power × hours a day × days ÷ 1000.</p>
        <p>After = the starting units − the appliance now + the appliance after. A change cannot save more units than the starting point has.</p>
        <p>
          The starting point is this cycle’s forecast (low, likely and high, each worked out separately). Without a forecast, it is your last bill, and
          the page says which one.
        </p>
        <p>
          Your current status is kept. One month at 200 units or less does not make a home protected, and one month at 100 units or less does not
          give lifeline. Going above a limit follows the same rules as the estimate and forecast pages.
        </p>
        <p>Without an approved tariff, or when the estimate cannot be worked out, only units are shown, with the reason. Nothing you type is saved.</p>
      </CardContent>
    </Card>
  );
}
