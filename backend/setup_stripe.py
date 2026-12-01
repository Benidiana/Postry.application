import os

import stripe
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))
stripe.api_key = os.environ["STRIPE_SECRET_KEY"]

CATALOG = [
    {"product_id": "postry_creator", "name": "Postry Creator", "tax_code": "txcd_10103001",
     "prices": [{"lookup_key": "creator_monthly", "amount": 2900, "currency": "usd", "interval": "month"},
                {"lookup_key": "creator_yearly", "amount": 24000, "currency": "usd", "interval": "year"}]},
    {"product_id": "postry_studio", "name": "Postry Studio", "tax_code": "txcd_10103001",
     "prices": [{"lookup_key": "studio_monthly", "amount": 7900, "currency": "usd", "interval": "month"},
                {"lookup_key": "studio_yearly", "amount": 66000, "currency": "usd", "interval": "year"}]},
]


def get_or_create_product(entry):
    for p in stripe.Product.list(active=True).auto_paging_iter():
        meta = p.to_dict().get("metadata", {})
        if meta.get("postry_product_id") == entry["product_id"] or meta.get("emergent_product_id") == entry["product_id"]:
            return p
    return stripe.Product.create(
        name=entry["name"],
        tax_code=entry["tax_code"],
        metadata={"managed_by": "postry", "postry_product_id": entry["product_id"]},
    )


for entry in CATALOG:
    product = get_or_create_product(entry)
    for p in entry["prices"]:
        existing = stripe.Price.list(lookup_keys=[p["lookup_key"]], active=True, limit=1).data
        if existing and (existing[0].unit_amount != p["amount"] or existing[0].currency != p["currency"]):
            stripe.Price.modify(existing[0].id, active=False)
            existing = []
        if not existing:
            stripe.Price.create(product=product.id, unit_amount=p["amount"], currency=p["currency"], lookup_key=p["lookup_key"],
                                transfer_lookup_key=True, recurring={"interval": p["interval"]})
        print("ok", p["lookup_key"])
