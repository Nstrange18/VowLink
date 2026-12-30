import { confirmDialog } from "../components/ui/alert-dialog";

// Kept under its old name for existing callers: now a shadcn AlertDialog, not a toast.
// The first question in the message becomes the title and the rest the description.
const DESTRUCTIVE = /delete|remove|unseat|reset/i;
export const showConfirmToast = ({ title, message = "", confirmLabel, confirmText, cancelText, onConfirm }) => {
  const split = !title && message.match(/^(.+?\?)\s+(.+)$/s);
  const label = confirmLabel || confirmText || "Confirm";
  return confirmDialog({
    title: title || (split ? split[1] : message),
    description: title ? message : split ? split[2] : undefined,
    confirmLabel: label,
    cancelLabel: cancelText,
    tone: DESTRUCTIVE.test(label) ? "danger" : undefined,
  }).then((ok) => { if (ok) onConfirm(); return ok; });
};
