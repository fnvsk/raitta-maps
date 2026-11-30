import json
import sys

import duckdb

release, out = sys.argv[1], sys.argv[2]
con = duckdb.connect()
con.execute("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2';")
rows = con.execute(
    f"""
    SELECT
      id,
      names.primary AS name,
      taxonomy.primary AS category,
      basic_category AS basic,
      operating_status AS status,
      confidence,
      websites,
      socials,
      emails,
      phones,
      brand.names.primary AS brand,
      addresses[1].freeform AS street,
      addresses[1].locality AS city,
      addresses[1].postcode AS postcode,
      addresses[1].country AS country,
      bbox.xmin AS lon,
      bbox.ymin AS lat
    FROM read_parquet('s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*', hive_partitioning=1)
    WHERE bbox.xmin BETWEEN 19.0 AND 31.6 AND bbox.ymin BETWEEN 59.6 AND 70.1
      AND (addresses[1].country IS NULL OR addresses[1].country = 'FI')
    """
).fetchall()
columns = ["id", "name", "category", "basic", "status", "confidence", "websites", "socials", "emails", "phones", "brand", "street", "city", "postcode", "country", "lon", "lat"]
with open(out, "w", encoding="utf-8") as f:
    for row in rows:
        item = {k: v for k, v in zip(columns, row) if v not in (None, [], "")}
        f.write(json.dumps(item, ensure_ascii=False) + "\n")
print(len(rows), "places")
