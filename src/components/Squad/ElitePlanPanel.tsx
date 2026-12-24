import type { ElitePlan, ElitePlanReviewType, ElitePlanSlotGroup } from "@atlas/domain";
import { PlayerLink } from "@/components/PlayerLink";
import { profileLabel } from "./squad-planning-view-model";

interface ElitePlanPanelProps {
  plan: ElitePlan;
  onSelectPlayer: (playerId: string) => void;
}

const REVIEW_LABELS: Record<ElitePlanReviewType, string> = {
  move_to_formation: "Move to formation",
  advanced_cycle_complete: "Elite main skills reached, free the slot",
  formal_review: "Below Core, decide: continue, formation or sell"
};

export function ElitePlanPanel({ plan, onSelectPlayer }: ElitePlanPanelProps) {
  const { totals } = plan;
  return (
    <section className="atlas-squad-panel atlas-elite-plan" aria-labelledby="elite-plan-title">
      <div className="atlas-squad-panel__heading">
        <h2 id="elite-plan-title" className="atlas-squad-panel__title">
          Road to Elite
        </h2>
        <span className="atlas-squad-planning-legend">
          Core {totals.core}/{totals.target} · Elite {totals.elite}/{totals.target}
        </span>
      </div>
      <div className="atlas-elite-plan__groups">
        <div className="atlas-elite-plan__group">
          <h3>First team by position</h3>
          <ul>
            {plan.lines.map((line) => (
              <li key={line.profile}>
                <span>{profileLabel(line.profile)}</span>
                <strong>
                  Core {line.core}/{line.target} · Elite {line.elite}/{line.target}
                </strong>
              </li>
            ))}
            <li>
              <span>Goalkeeper successor</span>
              <strong>{plan.goalkeeperSuccessorIds.length > 0 ? "Ready" : "Pending"}</strong>
            </li>
          </ul>
        </div>
        <div className="atlas-elite-plan__group">
          <h3>Advanced training slots</h3>
          <ul>
            {plan.slots.map((slot) => (
              <li key={`${slot.profile}:${slot.objective}`}>
                <span>{slotLabel(slot)}</span>
                <strong className={slot.playerIds.length > slot.quota ? "is-over" : undefined}>
                  {slot.playerIds.length}/{slot.quota}
                </strong>
              </li>
            ))}
          </ul>
        </div>
        <div className="atlas-elite-plan__group">
          <h3>Projects to review</h3>
          {plan.reviews.length === 0 ? (
            <p className="atlas-squad-panel__message">No advanced project needs a decision.</p>
          ) : (
            <ul>
              {plan.reviews.map((review) => (
                <li key={review.playerId}>
                  <PlayerLink playerId={String(review.playerId)} onSelectPlayer={onSelectPlayer}>
                    {review.playerName}
                  </PlayerLink>
                  <strong>
                    {review.age ?? "—"} · {REVIEW_LABELS[review.type]}
                  </strong>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function slotLabel(slot: ElitePlanSlotGroup): string {
  const purpose = slot.objective === "financial" ? "financial" : "elite";
  return `${profileLabel(slot.profile)} · ${purpose}`;
}
