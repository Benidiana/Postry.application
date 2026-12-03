# Postry design sheet

Product: Postry — drafts a week of posts in your voice
Who: Operators who sell what they know and need to sign in without a password
Decision: Open the inbox that received the link, or fix the address / resend here
First thing they see: Sealed envelope animation + “Check your inbox.”
Next action: Open a mail app, or wait for Resend
Job of this pass: Auth confirmation screen after requesting a magic link
Scope: One public screen (`/magic-link-sent`)
Idea: A letter lands, the flap seals, a stamp lands — then the copy column tells you exactly where the link went
Signature: CSS envelope sequence (letter → flap → stamp → trail) on a violet paper tile
Avoiding: Generic “check your email” card with a stock mail icon
Register: quiet · auth-magic-link-sent
Show: no
Dials: variance 4 · motion 6 · density 4
Kind: product
Mode: adopt existing
Recipe: piece only · Direction: n/a (existing Postry marketing kit)
Theme: Postry marketing tokens (pair: none)
Why this theme: Product already ships paper / ink / violet / mint on welcome.html
Rejected: Fernwork peach demo palette from the Lounge brief
Pairing: Bricolage Grotesque (display) + Inter (UI) + Caveat (hand notes)
Family: soft · radius 12–16px controls · tile 36px
Icons: inline SVG, currentColor, 24px strokes
Motion: cubic-bezier(.2,.7,.2,1) · timings from auth-magic-link-sent
Density: regular
Shell: none (auth)
Panel: none
Nav: Pricing · Radar · Help
Phone nav: none
Pieces: auth-magic-link-sent
Kept from their system: --paper #f3f5fb, --ink #0f0c29, --vio #6f52d6, --mint #43e5b4, --line #dde1ef, Bricolage + Inter, pill CTAs

## Sources
- theme Postry marketing — adopted from frontend/public/welcome.html
- pairing Bricolage + Inter — adopted from welcome.html; Caveat added for hand notes
- family soft — radius 12–16px (tile 36px from piece)
- auth-magic-link-sent — layout | motion | component — https://www.designlounge.live/demo/auth-magic-link-sent — point: kept (wrong address + didn’t arrive fixed on this screen; envelope sequence is the lead)
