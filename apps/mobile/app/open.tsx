import type { MyAccount } from "@strop/domain";
import { type Href, Redirect, useLocalSearchParams } from "expo-router";
import { useSalonMaybe } from "../src/api/account";
import { Import, Ready } from "../src/account/open/after";
import { missing, STEPS, type Step, useOpenDraft } from "../src/account/open/draft";
import { Basics, Hours, Kind, Prices } from "../src/account/open/steps";
import { backOr, NeedAccount } from "../src/account/parts";
import { isSlug } from "../src/account/path";
import { Body, Display, Load, Screen, Skeleton, TopBar } from "../src/ui/kit";

/** Opening a salon, one step per address: ?step=kind|basics|hours|prices, then ?step=import|ready&slug= once it exists. */
export default function Open() {
  return <NeedAccount>{(me) => <Steps me={me} />}</NeedAccount>;
}

function Steps({ me }: { me: MyAccount }) {
  const { step = "kind", slug, taken, new: fresh } = useLocalSearchParams<{ step?: string; slug?: string; taken?: string; new?: string }>();
  const draft = useOpenDraft();
  const after = step === "import" || step === "ready";
  const job = after ? me.memberships.find((m) => m.slug === slug && (m.role === "owner" || m.role === "admin")) : undefined;
  const salon = useSalonMaybe(job && isSlug(slug) ? slug : null);

  if (after) {
    if (!job) return <Screen header={<TopBar onBack={() => backOr("/")} />}><Display>Not your salon</Display><Body tone="muted">Only the owner or an admin can do this.</Body></Screen>;
    if (!salon.data) return <Screen header={<TopBar title={job.name} />}><Load q={salon}>{() => null}</Load></Screen>;
    return step === "import" ? <Import salon={salon.data} isNew={fresh === "1"} /> : <Ready salon={salon.data} role={job.role} />;
  }
  if (!draft) return <Screen><Skeleton rows={4} /></Screen>;
  const at = STEPS.includes(step as Step) ? (step as Step) : "kind";
  // Opened from a link or after a reload with earlier steps empty: start where something is missing.
  const first = STEPS.slice(0, STEPS.indexOf(at)).find((s) => missing(draft, s));
  if (first) return <Redirect href={`/open?step=${first}` as Href} />;
  if (at === "basics") return <Basics d={draft} taken={taken === "1"} />;
  if (at === "hours") return <Hours d={draft} />;
  if (at === "prices") return <Prices d={draft} />;
  return <Kind d={draft} />;
}
