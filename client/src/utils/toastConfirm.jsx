import { toast } from "./toast";

// A confirm prompt as a Sonner toast with Cancel and confirm buttons.
export const showConfirmToast = ({
  message,
  confirmLabel = "Confirm",
  onConfirm,
  toastId,
}) => {
  toast.warning(message, {
    toastId,
    position: "top-center",
    autoClose: false,
    action: { label: confirmLabel, onClick: () => onConfirm() },
    cancel: { label: "Cancel", onClick: () => {} },
  });
};
