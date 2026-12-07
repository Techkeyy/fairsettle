import type { Lease } from "../shared/lease";
import { fmtDate, same, span } from "./util";

export type Role = "landlord" | "tenant" | "referee" | "anyone";

export const roleOf = (l: Lease, me?: string): Role =>
  same(l.landlord, me) ? "landlord" : same(l.tenant, me) ? "tenant" : same(l.referee, me) ? "referee" : "anyone";

export const claimDeadline = (l: Lease) => l.endDate + l.claimWindow;

/** One plain sentence about what happens next, for list rows. */
export function nextText(l: Lease, role: Role, now: number): string {
  switch (l.state) {
    case "Created":
      return role === "tenant" ? "Pay the deposit with one signature" : "Waiting for the tenant to pay";
    case "Active":
      if (now < l.endDate) return `Lease runs for ${span(l.endDate - now)} more`;
      if (now <= claimDeadline(l)) return role === "landlord" ? `File a claim within ${span(claimDeadline(l) - now)}` : role === "tenant" ? "Add your move-out photos" : "Landlord may claim";
      return "No claim was filed. Anyone can return the deposit";
    case "Claimed":
      if (now <= l.responseDeadline) return role === "tenant" ? `Respond within ${span(l.responseDeadline - now)}` : `Tenant has ${span(l.responseDeadline - now)} to respond`;
      return "Tenant did not answer. Anyone can send it to the referee";
    case "Disputed":
      if (now <= l.decideDeadline) return `Referee decides within ${span(l.decideDeadline - now)}`;
      return "Referee did not decide. Anyone can settle";
    case "Settled":
      return "Settled";
    case "Cancelled":
      return "Cancelled by the landlord";
  }
}

export const stateLabel = (l: Lease) => l.state;
export const endText = (l: Lease) => fmtDate(l.endDate);
