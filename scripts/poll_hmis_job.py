import urllib.request, json

req = urllib.request.Request('http://localhost:3788/api/radiology/batch/batch_1794623315927_vvq72')
req.add_header('x-api-key', 'rad-suite-super-secret-crypto-token-2026')
req.add_header('Authorization', 'Bearer rad-suite-super-secret-crypto-token-2026')

with urllib.request.urlopen(req) as resp:
    data = json.loads(resp.read().decode())
    d = data.get('data', {})
    print(f"Job: {d.get('id')} | Status: {d.get('status')} | Processed: {d.get('processed')}/{d.get('total')} (Success: {d.get('successful')}, Failed: {d.get('failed')})")
    for it in d.get('items', []):
        print(f"  {it.get('accession')} -> {it.get('status')} {it.get('error', '')}")
