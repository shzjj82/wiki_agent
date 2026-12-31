import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { ensureInitialLocale, settleLocale } from "@/i18n";
import { registerPwa } from "@/components/settings/pwa";
import { bindExternalLinks } from "@/lib/openLink";
import { applyFontStep } from "@/store/fontSize";
import { restorePersistedSession } from "@/store/remoteStore";
import { router } from "./router";
import "./styles/index.css";

applyFontStep();

void Promise.all([
  restorePersistedSession().catch(() => undefined),
  ensureInitialLocale().catch(() => undefined),
]).then(() => {
  registerPwa();
  bindExternalLinks();
  createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />);
  void settleLocale().catch(() => undefined);
});
