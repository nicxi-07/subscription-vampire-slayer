from datetime import date, datetime, timedelta
from pathlib import Path

import pandas as pd
from flask import (
    Flask,
    flash,
    jsonify,
    redirect,
    render_template,
    request,
    session,
    url_for,
)


BASE_DIR = Path(__file__).resolve().parent
DATA_FILE = BASE_DIR / "subscriptions.csv"
REQUIRED_COLUMNS = ["name", "amount", "cycle", "category", "next_renewal_date"]
VALID_CYCLES = {"monthly", "yearly", "weekly", "quarterly"}
DEMO_NAME = "admin"
DEMO_PASSWORD = "password123"

app = Flask(__name__)
app.secret_key = "subscription-vampire-slayer-dev-key"


def ensure_data_file():
    if not DATA_FILE.exists() or DATA_FILE.stat().st_size == 0:
        pd.DataFrame(columns=REQUIRED_COLUMNS).to_csv(DATA_FILE, index=False)


def read_subscriptions():
    ensure_data_file()
    try:
        df = pd.read_csv(DATA_FILE)
    except (pd.errors.EmptyDataError, FileNotFoundError):
        df = pd.DataFrame(columns=REQUIRED_COLUMNS)

    for column in REQUIRED_COLUMNS:
        if column not in df.columns:
            df[column] = ""

    df = df[REQUIRED_COLUMNS].copy()
    df["amount"] = pd.to_numeric(df["amount"], errors="coerce").fillna(0).round(2)
    df["next_renewal_date"] = pd.to_datetime(
        df["next_renewal_date"], errors="coerce"
    ).dt.date
    df["cycle"] = df["cycle"].fillna("").astype(str).str.strip().str.lower()
    df["category"] = df["category"].fillna("Uncategorised").replace("", "Uncategorised")
    df["name"] = df["name"].fillna("").astype(str).str.strip()
    df = df[df["name"] != ""]
    return df.reset_index(drop=True)


def save_subscriptions(df):
    clean = df.copy()
    clean["amount"] = pd.to_numeric(clean["amount"], errors="coerce").fillna(0).round(2)
    clean["next_renewal_date"] = pd.to_datetime(
        clean["next_renewal_date"], errors="coerce"
    ).dt.strftime("%Y-%m-%d")
    clean = clean[REQUIRED_COLUMNS]
    clean.to_csv(DATA_FILE, index=False)


def cycle_to_monthly(amount, cycle):
    if cycle == "weekly":
        return amount * 52 / 12
    if cycle == "quarterly":
        return amount / 3
    if cycle == "yearly":
        return amount / 12
    return amount


def format_indian_date(value):
    if pd.isna(value):
        return ""
    return value.strftime("%d-%m-%Y")


def get_renewal_status(days_until):
    if days_until is None:
        return "Normal"
    if days_until <= 3:
        return "Urgent"
    if days_until <= 7:
        return "Upcoming"
    return "Normal"


def build_dashboard_data():
    df = read_subscriptions()
    today = date.today()
    alert_until = today + timedelta(days=7)

    subscriptions = []
    category_totals = {}
    monthly_total = 0

    for index, row in df.iterrows():
        amount = float(row["amount"])
        cycle = row["cycle"] if row["cycle"] in VALID_CYCLES else "monthly"
        monthly_amount = cycle_to_monthly(amount, cycle)
        monthly_total += monthly_amount
        category = row["category"] or "Uncategorised"
        category_totals[category] = category_totals.get(category, 0) + monthly_amount

        renewal_date = row["next_renewal_date"]
        days_until = None
        is_upcoming = False
        if pd.notna(renewal_date):
            days_until = (renewal_date - today).days
            is_upcoming = today <= renewal_date <= alert_until
        renewal_status = get_renewal_status(days_until)

        subscriptions.append(
            {
                "id": int(index),
                "name": row["name"],
                "amount": amount,
                "cycle": cycle.title(),
                "category": category,
                "next_renewal_date": renewal_date.strftime("%Y-%m-%d")
                if pd.notna(renewal_date)
                else "",
                "renewal_date_display": format_indian_date(renewal_date),
                "days_until": days_until,
                "is_upcoming": is_upcoming,
                "renewal_status": renewal_status,
                "renewal_status_class": renewal_status.lower(),
                "is_urgent": renewal_status == "Urgent",
            }
        )

    upcoming = sorted(
        [item for item in subscriptions if item["renewal_status"] in {"Urgent", "Upcoming"}],
        key=lambda item: item["days_until"],
    )

    return {
        "subscriptions": subscriptions,
        "monthly_total": round(monthly_total, 2),
        "yearly_total": round(monthly_total * 12, 2),
        "active_count": len(subscriptions),
        "upcoming": upcoming,
        "category_labels": list(category_totals.keys()),
        "category_values": [round(value, 2) for value in category_totals.values()],
    }


def validate_subscription_form(form):
    errors = []
    name = form.get("name", "").strip()
    category = form.get("category", "").strip() or "Uncategorised"
    cycle = form.get("cycle", "").strip().lower()
    renewal = form.get("next_renewal_date", "").strip()

    try:
        amount = round(float(form.get("amount", "")), 2)
        if amount < 0:
            errors.append("Amount must be zero or higher.")
    except ValueError:
        amount = 0
        errors.append("Amount must be a valid number.")

    if not name:
        errors.append("Subscription name is required.")
    if cycle not in VALID_CYCLES:
        errors.append("Billing cycle must be weekly, monthly, quarterly, or yearly.")

    try:
        datetime.strptime(renewal, "%Y-%m-%d")
    except ValueError:
        errors.append("Renewal date must use YYYY-MM-DD format.")

    return errors, {
        "name": name,
        "amount": amount,
        "cycle": cycle,
        "category": category,
        "next_renewal_date": renewal,
    }


def is_authenticated():
    return session.get("authenticated") is True


@app.route("/")
def home():
    return render_template("home.html")


@app.route("/login", methods=["GET", "POST"])
def login():
    if is_authenticated():
        return redirect(url_for("dashboard"))

    if request.method == "POST":
        name = request.form.get("name", "").strip()
        password = request.form.get("password", "")
        if name == DEMO_NAME and password == DEMO_PASSWORD:
            session["authenticated"] = True
            session["user"] = name
            return redirect(url_for("dashboard"))

        flash("Invalid demo credentials. Use admin / password123.", "error")
        return redirect(url_for("login"))
    return render_template("login.html")


@app.route("/logout")
def logout():
    session.clear()
    return redirect(url_for("login"))


@app.route("/dashboard")
def dashboard():
    if not is_authenticated():
        return redirect(url_for("login"))
    data = build_dashboard_data()
    return render_template("dashboard.html", **data)


@app.route("/add", methods=["POST"])
def add_subscription():
    errors, subscription = validate_subscription_form(request.form)
    if errors:
        for error in errors:
            flash(error, "error")
        return redirect(url_for("dashboard"))

    df = read_subscriptions()
    df = pd.concat([df, pd.DataFrame([subscription])], ignore_index=True)
    save_subscriptions(df)
    flash("Subscription added.", "success")
    return redirect(url_for("dashboard"))


@app.route("/update/<int:subscription_id>", methods=["POST"])
def update_subscription(subscription_id):
    df = read_subscriptions()
    if subscription_id < 0 or subscription_id >= len(df):
        flash("Subscription not found.", "error")
        return redirect(url_for("dashboard"))

    errors, subscription = validate_subscription_form(request.form)
    if errors:
        for error in errors:
            flash(error, "error")
        return redirect(url_for("dashboard"))

    for key, value in subscription.items():
        df.loc[subscription_id, key] = value
    save_subscriptions(df)
    flash("Subscription updated.", "success")
    return redirect(url_for("dashboard"))


@app.route("/delete/<int:subscription_id>", methods=["POST"])
def delete_subscription(subscription_id):
    df = read_subscriptions()
    if subscription_id < 0 or subscription_id >= len(df):
        flash("Subscription not found.", "error")
        return redirect(url_for("dashboard"))

    df = df.drop(index=subscription_id).reset_index(drop=True)
    save_subscriptions(df)
    flash("Subscription removed.", "success")
    return redirect(url_for("dashboard"))


@app.route("/upload", methods=["POST"])
def upload_csv():
    uploaded_file = request.files.get("csv_file")
    if not uploaded_file or uploaded_file.filename == "":
        flash("Please choose a CSV file to upload.", "error")
        return redirect(url_for("dashboard"))

    if not uploaded_file.filename.lower().endswith(".csv"):
        flash("Only CSV files are supported.", "error")
        return redirect(url_for("dashboard"))

    try:
        uploaded_df = pd.read_csv(uploaded_file)
    except Exception:
        flash("We could not read that CSV file.", "error")
        return redirect(url_for("dashboard"))

    missing_columns = [column for column in REQUIRED_COLUMNS if column not in uploaded_df.columns]
    if missing_columns:
        flash(f"CSV is missing columns: {', '.join(missing_columns)}.", "error")
        return redirect(url_for("dashboard"))

    uploaded_df = uploaded_df[REQUIRED_COLUMNS].copy()
    uploaded_df["amount"] = pd.to_numeric(uploaded_df["amount"], errors="coerce")
    uploaded_df["cycle"] = uploaded_df["cycle"].astype(str).str.strip().str.lower()
    uploaded_df["next_renewal_date"] = pd.to_datetime(
        uploaded_df["next_renewal_date"], errors="coerce"
    )
    uploaded_df["name"] = uploaded_df["name"].fillna("").astype(str).str.strip()

    invalid_rows = uploaded_df[
        uploaded_df["name"].eq("")
        | uploaded_df["amount"].isna()
        | uploaded_df["amount"].lt(0)
        | ~uploaded_df["cycle"].isin(VALID_CYCLES)
        | uploaded_df["next_renewal_date"].isna()
    ]
    if not invalid_rows.empty:
        flash(
            "Upload rejected. Check names, positive amounts, valid cycles, and renewal dates.",
            "error",
        )
        return redirect(url_for("dashboard"))

    uploaded_df["category"] = (
        uploaded_df["category"].fillna("Uncategorised").replace("", "Uncategorised")
    )
    uploaded_df["next_renewal_date"] = uploaded_df["next_renewal_date"].dt.strftime("%Y-%m-%d")

    existing_df = read_subscriptions()
    merged_df = pd.concat([existing_df, uploaded_df], ignore_index=True)
    save_subscriptions(merged_df)
    flash(f"Imported {len(uploaded_df)} subscriptions from CSV.", "success")
    return redirect(url_for("dashboard"))


@app.route("/clear-data", methods=["POST"])
def clear_data():
    if not is_authenticated():
        return redirect(url_for("login"))

    pd.DataFrame(columns=REQUIRED_COLUMNS).to_csv(DATA_FILE, index=False)
    flash("All subscriptions have been cleared.", "success")
    return redirect(url_for("dashboard"))


@app.route("/api/analytics")
def api_analytics():
    data = build_dashboard_data()
    return jsonify(
        {
            "labels": data["category_labels"],
            "values": data["category_values"],
            "monthly_total": data["monthly_total"],
            "yearly_total": data["yearly_total"],
        }
    )


@app.errorhandler(404)
def not_found(error):
    return render_template("home.html", error_message="That page was not found."), 404


@app.errorhandler(500)
def server_error(error):
    return render_template("home.html", error_message="Something went wrong."), 500


if __name__ == "__main__":
    ensure_data_file()
    app.run(debug=True)
