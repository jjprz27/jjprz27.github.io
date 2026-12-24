# Stockline

An inventory planning demo. It turns a sales forecast into dates: what to order, what to start building, and by when, including the parts that several products share.

**All of the data is made up.** Fernway Trail Co. is not a real company, and none of the products, quantities, costs or lead times come from one.

## What it does

- **Plans backward from the forecast.** Finds the day each item runs low, then subtracts the supplier or build time to get the day to act.
- **Follows shared parts.** Building tents, tarps, packs and hammocks all draws on the same fabric, so the fabric order looks at all four.
- **Plays the season.** Approve orders and builds day by day, throw curveballs, and compare the result with only reordering once things look low.
- **Answers "what if."** Change expected sales, supplier delays or the safety cushion and the plan updates.
- **Tests its forecasts.** Five methods are scored on past months using only the data available at the time. A new method replaces the baseline only if it misses by at least 10% less.
- **Checks the records first.** Flags placeholder quantities, negative stock and missing SKUs for a person to fix.

## Limits

- It is plain statistics, not machine learning.
- The plan assumes steady daily sales within a month and fixed lead times. The season adds random swings the plan cannot see.
- It suggests. A person approves every order.

## How it was made

My MBA capstone at Rollins was an inventory planning project for a small company. I led the data analysis and built a planning app for it. This is a rebuilt demo of that idea with none of the client's data.

I built it by directing AI coding tools (Claude Code and Codex): I set the problem, the rules and the checks.

## Run it

Plain HTML, CSS and JavaScript, with nothing to install.

    npm start     # then open http://localhost:8123
    npm test      # needs Node 20 or newer

Javier J. Perez, [LinkedIn](https://www.linkedin.com/in/javier-j-perez)
