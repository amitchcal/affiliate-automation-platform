# Hosting trial on Hostinger (decision D7)

Purpose: find out, before paying for another host, whether one deployed copy of Affiqube can serve several brand domains there. Last updated 28 December 2026.

## What is known, and what is not

| Question | Answer | Source |
| --- | --- | --- |
| Does it run Next.js? | Yes, from a GitHub repository, with a rebuild on each push | [Deploy a Node.js app](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/) |
| Which plans? | Hostinger's pages disagree: one says every web and cloud plan, another says Business and Cloud only. Check yours in the dashboard | [Plans, page 1](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/), [page 2](https://www.hostinger.com/support/?p=6553) |
| Can several domains reach one Node.js app? | **Unknown.** Each app connects to its own domain; parked domains exist for ordinary sites. Ask support before relying on it | [Custom domain](https://www.hostinger.com/support/how-to-connect-a-custom-domain-to-a-node-js-application/), [Parked domains](https://www.hostinger.com/support/1583404-how-to-park-a-domain/) |

## Question to send to Hostinger support

> I run one Next.js app as a Node.js web app. I want several different domains (for example brand-one.com and brand-two.com) to open the same app, each with its own SSL certificate, and the app must receive the original Host header. Is that possible on my plan, and how do I add the second domain?

If the answer is no, one site per app still works for the pilot: connect the brand's domain as the app's own domain, and use the temporary address for the admin screens.

## Steps

1. Apply every migration on Supabase, in order, and run each verify file.
2. In Hostinger: Add website, Web app, Import your Git repository, choose `affiliate-automation-platform` and the branch.
3. Add the settings in the build screen, never in the repository or a chat: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_HOSTS` (the temporary address, so it opens the admin screens), and `SITE_DNS_A_TARGETS` or `SITE_DNS_CNAME_TARGETS` (the address Hostinger tells you to point a domain at).
4. Deploy, open the temporary address and sign in.
5. Run Step 10 of the launch wizard with one brand domain.

## The trial passes when

- the admin screens open on the temporary address, and the brand's site opens on its own domain with a valid certificate;
- `https://<brand domain>/sitemap.xml` lists the pages, and an unknown domain pointed at the app shows "This site is not available";
- a second brand domain also works. If it does not, compare the cost of one Hostinger app for each brand with one Vercel Pro plan.
