<!--
SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
SPDX-License-Identifier: CC-BY-4.0
-->

# Koinographa: northstar

This northstar is the canonical statement of Koinographa's purpose. It is here to guide every design decision and feature proposal, and each is weighed against it. Where it and any other document disagree, this one is the authority and the other is the thing to fix; where it and the code disagree, the code is wrong. A change of intent is therefore made here first, in the same pull request as the code that follows it, so that no disagreement is ever left standing by accident.

## What it is

Koinographa is a desktop app for boards: drawings on which a person and AI agents work together. A board is an Excalidraw drawing with a side-car file beside it, holding what a drawing cannot: the questions asked of a shape and the answers joined to them, the agent's notes, and the signals that tell an agent the person wants it to look. The person draws and asks in the app; an agent reads and changes the same board through a small set of tools.

## Why it exists

Most of the exchange between a person and an agent is text in a conversation, which suits instructions and answers and suits poorly anything that has a shape: a design, a layout, the relations among parts. Pointing at a thing is easier than describing it. [garnet-scoping](https://github.com/ParkviewLab/garnet-scoping), the lab's app that shows what each Claude Code session is doing, first gave each session a board of its own, and showed that drawing to explain, and asking a question of the exact thing it concerns, are worth having. But a board tied to one session ends with the session, cannot be shared by the several sessions that work on one design, and cannot be kept with the rest of the person's notes. Koinographa makes the board a thing of its own.

## Intents

Koinographa serves two complementary intents: facets of one purpose, presented as peers rather than as one primary and the other secondary, and mutually reinforcing.

1. **A space made in common.** A board is where a person and agents think together by drawing: each can draw, point and ask, and each question stays joined to what it concerns until it is settled.

2. **A board is the person's document.** A board is a pair of ordinary files that the person keeps wherever they choose, that outlives any session, and that other tools can open.

### 1. A space made in common

The board serves an exchange, not only a picture. A question is anchored to a shape, the answer is joined to the question, and the exchange can continue as a chain; the person signals Review when the agent should look, and the agent's tools answer at once with what became of each request. Any agent may take part: the tools are served by an MCP server, carried for Claude Code by Koinographa's plugin and open to any other MCP client, and an agent finds any board by its name, and the boards attached to its session, without being told where they are. When a board is shared by several sessions, or edited on two machines, every participant's work is kept.

### 2. A board is the person's document

The board's own content is two files, `Name.excalidraw` and `Name.board.json`, written where the person chooses (a notes vault is one such place) and nowhere else; everything derived from them (the agent's text version, image copies) is kept in Koinographa's own folder and rebuilt when the board opens. The drawing stays a standard Excalidraw file, so a board is never locked into this app. What belongs to one machine (which sessions a board is attached to) is kept in that machine's settings, not in the board, so a board synced between workstations is the same board on each.

### How the intents reinforce each other

Because a board is a document and not a session's possession, it can be shared by every session and agent that works on its subject, and can outlive them; because many participants work on it, it must be a document whose every change is kept. The two meet at the side-car: it must carry the exchanges in full, for the first intent, and must hold nothing tied to one machine or session, for the second.

## Axioms

The same axioms support both intents, from different angles.

1. **The files are the board.** Whatever matters about a board is in its two files; anything else is derived and can be rebuilt.
2. **The person's folder holds only what the person made.** No caches, renderings or machine-specific records are written beside a board.
3. **Nothing is lost silently.** Edits from the person, from agents and from other machines are merged by element; where they cannot be, the person is told.
4. **One convention for every agent.** An agent learns one set of tools and one set of signals, whatever board it works on and whatever client it runs in.
5. **A small tool, not an environment.** Koinographa does boards. Other kinds of work with agents (text, rendered documents, 3D) belong in tools of their own, and the side-car is designed as the first instance of a convention they can share, not as a special case.

## Guiding questions

When making a decision, these are the questions to keep answering:

- Does this help a person and an agent understand each other about a thing that has a shape?
- Would the board still be whole if Koinographa were uninstalled and its files opened elsewhere?
- Does it keep everything that belongs to one machine out of the board's files?
- Would an agent other than a Claude Code session be able to do the same?
- Does it make Koinographa a larger thing, or a better board?

## What Koinographa is not

- **Not garnet-scoping.** It does not watch sessions or show their record; the Desk, garnet-scoping's record of a session, and the signals on it (Discuss, Hold) remain garnet-scoping's.
- **Not a text or document reviewer.** Comments on Markdown, HTML or code are other tools' work.
- **Not tied to one agent.** Claude Code is the first client, not the only one.

---
<sub>© 2026 Gary Frattarola · Licensed under [CC-BY-4.0](../LICENSES/CC-BY-4.0.txt)</sub>
