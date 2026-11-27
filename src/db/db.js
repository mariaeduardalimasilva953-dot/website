import dotenv from "dotenv";

dotenv.config();

const {
    CLOUDFLARE_ACCOUNT_ID,
    CLOUDFLARE_D1_DATABASE_ID,
    CLOUDFLARE_API_TOKEN
} = process.env;

const endpoint = `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/d1/database/${CLOUDFLARE_D1_DATABASE_ID}/query`;

async function query(sql, params = []) {
    if (!CLOUDFLARE_ACCOUNT_ID || !CLOUDFLARE_D1_DATABASE_ID || !CLOUDFLARE_API_TOKEN) {
        throw new Error("Cloudflare environment variables are missing.");
    }

    const response = await fetch(endpoint, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${CLOUDFLARE_API_TOKEN}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            sql,
            params
        })
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
        console.error("Cloudflare D1 Error:", {
            status: response.status,
            errors: data.errors
        });

        throw new Error(
            data.errors?.map(error => error.message).join(", ") ||
            `Database request failed: HTTP ${response.status}`
        );
    }

    return data.result[0];
}

async function first(sql, params = []) {
    const result = await query(sql, params);
    return result.results?.[0] ?? null;
}

async function all(sql, params = []) {
    const result = await query(sql, params);
    return result.results ?? [];
}

async function run(sql, params = []) {
    const result = await query(sql, params);

    return {
        success: result.success,
        changes: result.meta?.changes,
        lastRowId: result.meta?.last_row_id
    };
}

export {
    query,
    first,
    all,
    run
};

export default {
    query,
    first,
    all,
    run
};