# Update the LinkedIn Insight Tag

Replace the LinkedIn partner ID with `10299930`, as provided in the uploaded tag.

## Change

- In `src/lib/linkedin-insight.ts`, change `PARTNER_ID` from `10593732` to `10299930` and remove the outdated account annotation.
- Keep the qualified-lead conversion ID `32991730` unchanged.
- Preserve the existing tag loader, consent checks, event IDs and qualified-lead firing behaviour. Do not paste a second script or the unconditional noscript tracking image into the page, which would bypass the existing consent checks.
- Leave all other tracking and page content untouched.

## Verification

Check that the browser registers partner ID `10299930` and the conversion call retains `32991730`, using intercepted tracking requests so verification does not send test events to LinkedIn. Check the build result after the change.

LinkedIn Campaign Manager receipt still requires confirmation there after publishing and a real eligible submission.
