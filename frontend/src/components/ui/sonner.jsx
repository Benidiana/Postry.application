import { Toaster as Sonner, toast } from "sonner";

const Toaster = ({ ...props }) => (
  <Sonner
    theme="light"
    className="toaster group"
    closeButton
    richColors
    toastOptions={{
      classNames: {
        toast:
          "!bg-[#FFFDFB] !text-[#18181b] !border-[#EBE3DA] !shadow-[0_12px_40px_rgba(28,25,23,0.12)]",
        title: "!text-[#18181b]",
        description: "!text-[#52525b]",
        success: "!bg-[#f3faf6] !text-[#1f6b45] !border-[#d7ebe0]",
        error: "!bg-[#fef2f2] !text-[#991b1b] !border-[#fecaca]",
        actionButton: "!bg-[#6e56cf] !text-white",
        cancelButton: "!bg-[#f4f4f5] !text-[#52525b]",
        closeButton: "!bg-white !border-[#e4e4e7] !text-[#52525b]",
      },
      style: {
        background: "#FFFDFB",
        color: "#18181b",
        border: "1px solid #EBE3DA",
        fontFamily: "'Instrument Sans', 'Plus Jakarta Sans', sans-serif",
      },
    }}
    {...props}
  />
);

export { Toaster, toast };
