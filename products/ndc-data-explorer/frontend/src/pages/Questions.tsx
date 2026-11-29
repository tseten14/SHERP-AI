/**
 * Screen: questions we could study later.
 *
 * Locked questions name what is missing. They do not invent an answer.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { PageFrame } from "@/components/PageFrame";
import { ANSWERABLE_QUESTION, FEATURED_QUESTIONS, MORE_QUESTIONS, QUESTION_GROUPS, type StudyQuestion } from "@/lib/study-questions";

export default function Questions() {
  const [openId, setOpenId] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  return (
    <PageFrame title="Questions" lede="Pick a question. If the information is missing, we will say so.">
        <div className="border-t border-border">
          {FEATURED_QUESTIONS.map((question, index) => (
            <QuestionCard
              key={question.ask}
              question={question}
              open={openId === String(index)}
              onToggle={() => setOpenId((current) => current === String(index) ? null : String(index))}
            />
          ))}
        </div>

        <section className="mt-10 border-t border-border pt-6">
          <h2 className="font-display text-xl font-medium leading-snug">{ANSWERABLE_QUESTION.ask}</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{ANSWERABLE_QUESTION.note}</p>
          <Link className="mt-4 inline-block text-sm font-medium text-primary underline underline-offset-2" to={ANSWERABLE_QUESTION.href}>
            Open the dashboard
          </Link>
        </section>

        <button
          type="button"
          className="mt-8 text-base font-medium text-primary underline underline-offset-2"
          aria-expanded={more}
          onClick={() => setMore((value) => !value)}
        >
          {more ? "Hide more questions" : "More questions"}
        </button>
        {more && (
          <div className="mt-4 space-y-8">
            <p className="text-sm leading-relaxed text-muted-foreground">
              These are questions we could study later. They are not advice.
            </p>
            {QUESTION_GROUPS.map((group) => {
              const rows = MORE_QUESTIONS.filter((question) => question.group === group);
              if (!rows.length) return null;
              return (
                <section key={group}>
                  <h2 className="font-display text-xl font-medium">{group}</h2>
                  <div className="mt-3 space-y-3">
                    {rows.map((question) => (
                      <QuestionCard
                        key={question.ask}
                        question={question}
                        open={openId === question.ask}
                        onToggle={() => setOpenId((current) => current === question.ask ? null : question.ask)}
                      />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
    </PageFrame>
  );
}

function QuestionCard({ question, open, onToggle }: { question: StudyQuestion; open: boolean; onToggle: () => void }) {
  return (
    <div className="border-b border-border">
      <button type="button" className="w-full break-words py-4 text-left text-base font-medium leading-snug hover:text-primary" aria-expanded={open} onClick={onToggle}>
        {question.ask}
      </button>
      {open && (
        <div className="motion-panel border-t border-border py-4">
          <p className="font-semibold">We can’t answer this yet.</p>
          <p className="mt-2 text-sm text-muted-foreground">We would need:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            {question.need.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
