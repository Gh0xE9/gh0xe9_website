---
title: "ARTEX can map your perimeter in minutes. You need to know your own assets faster than that."
description: Automated attack tools such as ARTEX can map internet-facing assets in minutes. Organizations need a current inventory of their own exposure, and NextAssets is an open-source ASM platform built for that work.
pubDate: 2026-11-30
tags:
  - Cybersecurity
  - NextAssets
  - Asset Discovery
lang: en
---

ARTEX and tools like it have made it much faster to go after a company's public-facing systems. You no longer need a large team or a long engagement to get a usable map of internet-exposed IPs, domains, and services. Public forks are easy to find, and standing up an instance is no longer a specialist project. The scan side of an attack is getting cheap and quick.

If an automated tool can find your exposed assets in minutes, the defensive side has to start from a simpler requirement: you should already know what you have on the public internet, and you should notice when that list changes. A forgotten staging host, a dangling subdomain, an Elastic IP that never went back into inventory, a service that showed up on a new port over the weekend — that is what these tools actually hit. If your own list is stale, you are finding out about those assets the same way an attacker does, only later.

This is an inventory problem first, not a "buy another box" problem. You need a current map of internet-facing IPs, domains, ports, and services, including cloud addresses that were allocated and never tied to a project. You also need that map to update when something appears, disappears, or changes, and you need an owner for each item. A list with no owner is just a recon report with your name on it.

That is the gap we built NextAssets to fill. It is an open-source, self-hosted attack surface management platform. You can run distributed scanner nodes, pull in cloud assets (including AWS instances and Elastic IPs), keep a live inventory, and get notified when a new port shows up, a host goes offline, or a service title changes. You can also export the result as Excel or PDF. The English UI is available now, and the project is on GitHub:

https://github.com/Gh0xE9/NextAssets

![NextAssets dashboard](/images/articles/artex-perimeter/dashboard.png)

A longer write-up of the design and a Lite deployment walkthrough is here:

https://gh0xe9.top/en/articles/nextassets-lite-bu-shu-yu-shi-yong-zhi-nan/

![Scheduled rescans and change history](/images/articles/artex-perimeter/changes.png)

ARTEX does not invent your attack surface. It just finds it faster than a lot of internal inventories can. If you are responsible for a perimeter, the practical question is whether you can list what you have reachable from the internet right now, and whether you would notice if that list changed tomorrow. NextAssets is our answer to that question.
