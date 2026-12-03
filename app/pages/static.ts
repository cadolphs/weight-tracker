// Privacy and terms: plain pages that still register the offline shell so the
// legal text is readable where the record is.
import { registerServiceWorker } from "../shell/composition";

registerServiceWorker();
document.documentElement.dataset["ready"] = "true";
