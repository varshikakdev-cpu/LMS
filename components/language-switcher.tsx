'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Globe } from "lucide-react";
import { cn } from "@/lib/utils";
import { locales, localeNames } from "@/i18n";

export function LanguageSwitcher() {
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations('common');

  const switchLocale = (newLocale: string) => {
    document.cookie = `NEXT_LOCALE=${encodeURIComponent(newLocale)}; Path=/; Max-Age=31536000; SameSite=Lax`;
    const currentPath = pathname;
    const parts = currentPath.split('/');
    // Parts: ["", "en", "dashboard"]

    // Check if parts[1] is a locale
    if ((locales as readonly string[]).includes(parts[1])) {
      parts[1] = newLocale;
    } else {
      // Should not happen with 'always' prefix providing middleware works.
      // But if we are at root /, and middleware didn't redirect for some reason?
      // Just insert it.
      parts.splice(1, 0, newLocale);
    }

    const newPath = parts.join('/').replace('//', '/');
    router.push(newPath);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-testid="language-switcher-trigger"
        className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "w-9 px-0")}
      >
        <Globe className="h-[1.2rem] w-[1.2rem] rotate-0 scale-100 transition-all" />
        <span className="sr-only">{t('toggleLanguage')}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {locales.map((loc) => (
          <DropdownMenuItem
            key={loc}
            data-testid={`language-option-${loc}`}
            onClick={() => switchLocale(loc)}
          >
            {localeNames[loc]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
