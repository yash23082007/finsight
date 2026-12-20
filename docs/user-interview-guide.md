# FinSight User Interview Guide

**Purpose:** Validate the core job (statement → understanding → salary-cycle plan → trusted insight) before building checkout or expanding scope.
**Audience:** 15–20 people — primarily salaried early-career users in India; a smaller household/couple subset.
**Duration:** 30–45 minutes per interview.
**Rule:** Do not lead with "Would you use our AI?" Ask about recent behavior, pain, workarounds, and actual spending on tools.

---

## 1. Before the interview

- Recruit via personal network, community groups, and fintech-adjacent spaces. Screen for: uses UPI regularly, has ≥6 months of salary income, currently tracks money somehow (or admits they don't).
- Get consent to take notes. Do not record screen shares of real statements unless the participant explicitly agrees and we can guarantee deletion.
- Prepare a note template (section 6) and the hypothesis grid (section 7).

## 2. Opening script (2–3 min)

> "Thanks for making time. I'm researching how people in India keep track of their money — not selling anything today. I'll ask you to show me how you do things on your phone or computer, the way you actually do them. There are no wrong answers, and anything you share stays between us. You can skip any question. Sound good?"

## 3. Warm-up: current behavior (5 min)

- "Walk me through the last time you wanted to know how much you spent this month. What did you actually do?"
- "How do you usually keep track of money — app, spreadsheet, nothing, mental math? Show me if you can."
- "When did you last check a bank or UPI statement? What were you looking for?"

## 4. Task demonstrations (15–20 min)

Ask participants to **demonstrate**, not describe. Silence is fine — let them struggle; struggle is the data.

### 4.1 "How much did you spend this month?"
- "Show me how you'd find that out right now."
- Probe: Which app/screen? How many steps? Did they trust the number? Did they include all accounts?
- Note: workarounds (screenshotting UPI history, mentally summing, ignoring cash).

### 4.2 "Review a UPI or card statement"
- "Show me the last statement you looked at. How did you make sense of the descriptions?"
- Probe: Can they tell a subscription from a one-off? Do they recognize merchants from UPI narrations like `UPI/DR/.../MERCHANT/REF`?
- Note: confusion points, abandoned attempts, manual categorization effort.

### 4.3 "Plan bills before payday"
- "When did you last worry about whether you'd make it to payday? What did you do?"
- Probe: Do they list EMIs/rent/utilities anywhere? Spreadsheet? Notes app? Nothing?
- Note: whether they think in "salary-to-salary," envelopes, or 50/30/20-style splits.

### 4.4 "Detect subscriptions or unexpected charges"
- "Tell me about a recurring charge you forgot about, or an unexpected debit. How did you find it?"
- Probe: Which subscriptions do they actually pay for? Have they ever cancelled one after finding it?
- Note: emotional reaction (annoyance, surprise) vs. indifference.

### 4.5 "Decide whether you trust an insight"
- "Has any app or person ever told you something about your money that you didn't believe? What happened?"
- Probe: What evidence would make them trust a number? (Show them a sample insight *after* this question, not before.)
- Note: what evidence they ask for unprompted — this directly shapes FinSight's evidence display.

### 4.6 "Pay for existing financial apps or reports"
- "What do you currently pay for — apps, reports, advisors? Walk me through the last purchase."
- Probe: What made it worth it? What would make them stop paying? Any free alternatives they tried and abandoned?
- Note: price anchors, churn reasons, what they'd pay *more* for.

## 5. Concept reaction (10 min) — after behavior, not before

Show three one-screen concepts (clickable prototype or printed mock):

1. Generic AI finance copilot chat.
2. Salary-to-salary planner (income → obligations → flexible spend → savings goal → "estimated remaining" with labeled assumptions).
3. Statement explainer + monthly review with visible evidence per insight.

For each: "What would this replace in your current routine? What's missing? What would make you distrust it?"

Then a forced rank: "If you could only keep one, which?"

## 6. Note template (fill during/after)

```
Participant: __________  Date: ____  Segment: ☐ salaried ☐ student ☐ household ☐ other
Current tracking method: __________
Spending this month — steps taken: ____  Time: ____  Trusted result? Y/N
Statement review — pain points: __________
Bill planning — method: __________  Missed-payment story: __________
Subscription detection — story: __________
Trust — evidence demanded: __________
Current spend on finance tools: ₹____/mo  Churn reason: __________
Concept ranking: 1>__ 2>__ 3>__
Verbatim quotes worth keeping: __________
```

## 7. Synthesis grid (after ~10 interviews)

Map each interview to the plan's hypotheses:

| Hypothesis | Evidence for | Evidence against | Confidence |
|---|---|---|---|
| Users struggle to answer "what did I spend" | | | |
| Salary-to-salary planning resonates | | | |
| Evidence-backed insights build trust | | | |
| Recurring-charge detection is a paid-value job | | | |
| Monthly review drives return visits | | | |
| Willingness to pay ₹149–249/mo exists | | | |

**Decision rule:** proceed to pricing-page test only if ≥60% of participants demonstrate the pain unprompted *and* ≥30% name a current paid tool or express concrete willingness to pay for the review/planning job.

## 8. Rules

- Never ask "would you use AI?" — ask what they did last week.
- Never demo FinSight features before the trust question (4.5).
- Record pain, not politeness. "That's nice" is not evidence; a workaround they showed you is.
- Do not collect real statements, account numbers, or credentials during interviews.
