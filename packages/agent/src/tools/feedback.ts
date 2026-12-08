import { domainTool, ok, optionalString, requiredString, services } from "./common";
import { approval } from "./targets";

// "Tell the ME3 team": the owner's ME3 could not do something, and the owner agrees to report it.
// The report says what was missing in general terms; the owner sees the exact words before it goes.
export const GAP_AREAS = ["journal", "tasks", "calendar", "email", "people", "sites", "payments", "news", "home", "other"];

export function feedbackTools() {
  return [
    domainTool("core.feedback.gap_report", async (args, context) => {
      const service = services(context).feedback;
      if (!service) throw new Error("Reports to the ME3 team aren't available on this installation.");
      const area = GAP_AREAS.includes(String(args.area)) ? String(args.area) : "other";
      const line = (value: string, label: string) => {
        if (value.length > 300) throw new Error(`Keep "${label}" under 300 characters.`);
        return value;
      };
      const asked = line(requiredString(args.asked, "What was asked"), "asked");
      const missing = line(requiredString(args.missing, "What ME3 could not do"), "missing");
      const wanted = line(optionalString(args.wanted)?.trim() || "", "wanted");
      const pending = approval(context, "Tell the ME3 team", missing, { area, asked, missing, wanted });
      if (pending) return pending;
      context.signal.throwIfAborted();
      await service.reportGap({ area, asked, missing, wanted }, context.signal);
      return ok({ sent: true });
    }),
  ];
}
