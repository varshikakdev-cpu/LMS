'use client';

import { useTransition } from 'react';
import { usePathname } from 'next/navigation';
import { useRouter } from 'next-nprogress-bar';
import { useLocale, useTranslations } from 'next-intl';
import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Globe, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { locales, localeNames } from "@/i18n";

export function LanguageSwitcher() {
  const pathname = usePathname();
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('common');
  const [isPending, startTransition] = useTransition();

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
    startTransition(() => {
      router.push(newPath);
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-testid="language-switcher-trigger"
        disabled={isPending}
        className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "gap-1.5 px-2.5")}
      >
        {isPending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Globe className="h-4 w-4 shrink-0" />
        )}
        <span className="text-xs font-medium">
          {locale === 'ta' ? 'தமிழ்' : locale.toUpperCase()}
        </span>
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
