import type { ComponentProps } from "react"
import Link from "next/link"
import { cn } from "cn"
import type { VariantProps } from "class-variance-authority"
import { buttonVariants } from "./button"

/**
 * A link that looks like a button. Button with render={<Link />} would give it
 * role="button", and screen readers would announce a button, not a link.
 */
export function LinkButton({
  className,
  variant = "default",
  size = "default",
  ...props
}: ComponentProps<typeof Link> & VariantProps<typeof buttonVariants>) {
  return <Link data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />
}
