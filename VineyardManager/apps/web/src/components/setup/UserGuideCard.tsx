import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import {
  USER_GUIDE_FAQ,
  USER_GUIDE_PDF_HREF,
  USER_GUIDE_SECTIONS,
} from "@/content/userGuide";

export function UserGuideCard() {
  useEffect(() => {
    const scrollToGuide = () => {
      if (window.location.hash !== "#user-guide") return;
      document.getElementById("user-guide")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    };
    scrollToGuide();
    window.addEventListener("hashchange", scrollToGuide);
    return () => window.removeEventListener("hashchange", scrollToGuide);
  }, []);

  return (
    <Card id="user-guide" className="mb-6 scroll-mt-24">
      <p className="text-sm font-medium text-primary">Help</p>
      <div className="mt-1 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle>User Guide & Quick FAQ</CardTitle>
          <CardDescription>
            Field and office reference for every role. Expand a question or
            download the PDF.
          </CardDescription>
        </div>
        <Button asChild variant="outline" size="smTouch">
          <a href={USER_GUIDE_PDF_HREF} download>
            Download PDF
          </a>
        </Button>
      </div>

      <div className="mt-5 space-y-2">
        {USER_GUIDE_SECTIONS.map((section) => (
          <details
            key={section.id}
            className="rounded-lg border border-border bg-background/60 px-3 py-2"
          >
            <summary className="min-h-11 cursor-pointer py-2 font-semibold text-foreground">
              {section.title}
            </summary>
            <p className="text-sm text-muted">{section.audience}</p>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph} className="mt-2 text-sm text-foreground">
                {paragraph}
              </p>
            ))}
            {section.bullets ? (
              <ul className="mt-2 list-disc space-y-1 pb-2 pl-5 text-sm text-foreground">
                {section.bullets.map((bullet) => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
            ) : null}
          </details>
        ))}
      </div>

      <div className="mt-6">
        <h3 className="text-base font-semibold text-foreground">Quick FAQ</h3>
        <div className="mt-3 space-y-2">
          {USER_GUIDE_FAQ.map((item) => (
            <details
              key={item.id}
              className="rounded-lg border border-border bg-background/60 px-3 py-2"
            >
              <summary className="min-h-11 cursor-pointer py-2 font-medium text-foreground">
                {item.question}
              </summary>
              <p className="pb-2 text-sm text-muted">{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </Card>
  );
}
