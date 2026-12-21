import "server-only";

import { cache } from "react";
import { headers } from "next/headers";
import { taxDestination } from "@/lib/tax/navigation";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { reportUnexpectedError } from "@/lib/error-report";
import { readBootstrapData } from "@/lib/server/bootstrap-data";

/** React cache deduplicates only within this server request; user data is never globally cached. */
export const getInitialAppData = cache(async () => {
  const user = await getSessionUser();
  if (!user) {
    const target = (await headers()).get("x-fp-tax-return");
    if (target?.startsWith("/tax-estimate?")) {
      const safe = taxDestination(new URLSearchParams(target.slice("/tax-estimate?".length)));
      if (target === safe) redirect("/login?next=" + encodeURIComponent(safe));
    }
    redirect("/login");
  }

  // An unavailable initial read must not prevent the existing client retry path.
  const bootstrap = await readBootstrapData(user, true, { shell: true }).catch(error => {
    reportUnexpectedError(error);
    return null;
  });
  return { user, bootstrap };
});
