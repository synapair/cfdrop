import type { ReactNode } from "react";
import { buttonClasses, Card } from "@cfdrop/ui";
import type { Locale } from "../../shared/index.ts";
import { ABOUT } from "../i18n/about.ts";
import { CLI_COMMAND, DOWNLOAD_URL } from "../seo.ts";

function Heading({ children }: { children: ReactNode }) {
  return <h2 className="text-base font-bold tracking-tight sm:text-[17px]">{children}</h2>;
}

/** What CF Drop is, shown under the upload form until the visitor signs in. */
export function AboutSection({ locale }: { locale: Locale }) {
  const text = ABOUT[locale];
  return (
    <div className="mt-12 flex flex-col gap-10">
      <div className="grid gap-8 md:grid-cols-2 md:gap-12">
        <section className="flex flex-col gap-3">
          <Heading>{text.heading}</Heading>
          <p className="text-[15px] leading-relaxed text-muted-foreground">{text.intro}</p>
        </section>
        <section className="flex flex-col gap-3">
          <Heading>{text.stepsHeading}</Heading>
          <ol className="flex list-decimal flex-col gap-1.5 ps-5 text-[15px] leading-relaxed text-muted-foreground marker:text-brand">
            {text.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>
      </div>

      <div className="grid gap-8 md:grid-cols-3">
        {text.questions.map(({ question, answer }) => (
          <section key={question} className="flex flex-col gap-2">
            <h3 className="text-[15px] font-semibold">{question}</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">{answer}</p>
          </section>
        ))}
      </div>

      <Card>
        <div className="flex flex-col gap-3">
          <Heading>{text.appsHeading}</Heading>
          <p className="text-[15px] text-muted-foreground">{text.apps}</p>
          <div className="flex flex-wrap items-center gap-3">
            <code className="rounded-lg border border-border px-3 py-1.5 font-mono text-sm">
              {CLI_COMMAND}
            </code>
            <a
              href={DOWNLOAD_URL}
              target="_blank"
              rel="noopener"
              className={buttonClasses({ variant: "secondary", size: "sm" })}
            >
              {text.download}
            </a>
          </div>
        </div>
      </Card>
    </div>
  );
}
