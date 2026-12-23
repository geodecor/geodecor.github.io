import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

const Toaster = ({ theme = "system", ...props }: ToasterProps) => {
  return (
    <Sonner
      theme={theme}
      className="toaster group pointer-events-none select-none"
      icons={{
        success: <CircleCheckIcon className="size-3.5 text-emerald-500" />,
        info: <InfoIcon className="size-3.5 text-sky-500" />,
        warning: <TriangleAlertIcon className="size-3.5 text-amber-500" />,
        error: <OctagonXIcon className="size-3.5 text-rose-500" />,
        loading: <Loader2Icon className="size-3.5 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--toast-bg)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "12px",
          "--width": "308px",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast:
            "cn-toast text-xs font-sans pointer-events-none select-none backdrop-blur-xl rounded-xl",
          title: "text-xs leading-snug font-medium",
          description: "text-[11px] leading-snug",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
