import { Mark } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";

/** Split layout from the 21st.dev login form: photo left, form right. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh w-full bg-canvas">
      <div className="relative hidden w-full md:block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/login-karakoram.webp" alt="Karakoram peak at sunrise, Gilgit-Baltistan" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-8 text-white">
          <p className="text-sm font-semibold">Durr &amp; Zircon Consortium</p>
          <p className="text-xs text-white/70">Operations platform · data held in Pakistan</p>
        </div>
      </div>
      <div className="relative flex w-full flex-col items-center justify-center px-4 py-12">
        <div className="absolute left-4 right-4 top-4 flex items-center justify-between">
          <Mark className="size-8 md:invisible" />
          <ThemeToggle />
        </div>
        {children}
      </div>
    </div>
  );
}
