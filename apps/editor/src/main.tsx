import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { settleLocale } from "@/i18n";
import { registerPwa } from "@/components/settings/pwa";
import { bindExternalLinks } from "@/lib/openLink";
import { restorePersistedSession } from "@/store/remoteStore";
import { router } from "./router";
import "./styles/index.css";

void restorePersistedSession()
  .catch(() => undefined)
  .then(() => {
    registerPwa();
    bindExternalLinks();
    createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />);
    void settleLocale().catch(() => undefined);
  });
