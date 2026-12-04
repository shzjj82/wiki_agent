import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { settleLocale } from "@/i18n";
import { registerPwa } from "@/components/pwa-install";
import { bindExternalLinks } from "@/lib/openLink";
import { ensureLatestWebVersion } from "@/lib/webVersion";
import { restorePersistedSession } from "@/store/remoteStore";
import { router } from "./router";
import "./styles/index.css";

void settleLocale()
  .catch(() => undefined)
  .then(() => restorePersistedSession())
  .then(() => ensureLatestWebVersion())
  .then((reloading) => {
    if (reloading) {
      return;
    }
    registerPwa();
    bindExternalLinks();
    createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />);
  });
