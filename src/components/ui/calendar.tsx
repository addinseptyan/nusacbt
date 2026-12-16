"use client"

import * as React from "react"
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { DayPicker } from "react-day-picker"
import { cn } from "cn"
import { buttonVariants } from "@/components/ui/button"

// Kalender shadcn berbasis react-day-picker v9.
function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  ...props
}: React.ComponentProps<typeof DayPicker>) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn("p-3", className)}
      classNames={{
        root: "w-fit",
        months: "flex flex-col gap-4 sm:flex-row",
        month: "flex w-full flex-col gap-4",
        nav: "absolute inset-x-3 top-3 flex items-center justify-between",
        button_previous: cn(buttonVariants({ variant: "outline" }), "size-8 rounded-lg bg-transparent p-0"),
        button_next: cn(buttonVariants({ variant: "outline" }), "size-8 rounded-lg bg-transparent p-0"),
        month_caption: "flex h-8 items-center justify-center px-8",
        caption_label: "text-sm font-semibold",
        weekdays: "flex",
        weekday: "w-8 text-[0.75rem] font-medium text-muted-foreground",
        week: "mt-1 flex w-full",
        day: "relative p-0 text-center text-sm",
        day_button: cn(buttonVariants({ variant: "ghost" }), "size-8 rounded-lg p-0 font-normal aria-selected:opacity-100"),
        selected: "bg-primary text-primary-foreground rounded-lg [&>button]:bg-primary [&>button]:text-primary-foreground",
        today: "[&>button]:font-bold [&>button]:text-primary",
        outside: "text-muted-foreground/60 aria-selected:text-muted-foreground",
        disabled: "text-muted-foreground opacity-50",
        hidden: "invisible",
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) =>
          orientation === "left" ? <ChevronLeftIcon className="size-4" /> : <ChevronRightIcon className="size-4" />,
      }}
      {...props}
    />
  )
}

export { Calendar }
