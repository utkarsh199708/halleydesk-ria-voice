/* The renewal estimate's model, as data. Copied from the demo's score-model.js, which
   tools/ml/train.py generated on 2026-11-21. It was trained on made-up history (48000 synthetic
   past renewals), not on any broker's customers: `trainedOn` says so, and every place that
   describes the estimate must say so until a model trained on the broker's own renewals
   replaces this file. Replace the whole object; do not edit weights by hand. */
import type { ScoreModel } from './model-types.js';

export const SCORE_MODEL: ScoreModel = {
  "synthetic": true,
  "trainedAt": "2026-11-21",
  "rows": 48000,
  "trainRows": 38400,
  "testRows": 9600,
  "folds": 5,
  "seed": 7,
  "renewRate": 0.6607,
  "model": "logistic",
  "modelLabel": "Logistic regression",
  "intercept": 0.4628554576975238,
  "base": 0.5349698685763872,
  "groups": [
    {
      "key": "history",
      "label": "History with you"
    },
    {
      "key": "price",
      "label": "Price"
    },
    {
      "key": "vehicle",
      "label": "Vehicle and cover"
    },
    {
      "key": "contact",
      "label": "Contact this cycle"
    },
    {
      "key": "relationship",
      "label": "Relationship"
    },
    {
      "key": "timing",
      "label": "Timing"
    }
  ],
  "factors": [
    {
      "key": "years_with_us",
      "group": "history",
      "label": "Years with you",
      "source": "Policy system: first policy date for this customer",
      "kind": "bins",
      "labels": [
        "1 year (first renewal with you)",
        "2 years",
        "3 to 4 years",
        "5 to 7 years",
        "8 years or more"
      ],
      "edges": [
        2,
        3,
        5,
        8
      ],
      "clip": [
        1,
        30
      ],
      "score": {
        "type": "linear",
        "coef": 0.04895814715457097,
        "center": 2.86953125,
        "present": 0.012748312130712819,
        "missing": -0.17478388608102147
      },
      "ref": 1.609461984982315e-17,
      "refFrom": "average",
      "suppliedShare": 0.9120572916666667
    },
    {
      "key": "paid_days_before_expiry_last_year",
      "group": "history",
      "label": "When last year's renewal was paid",
      "source": "Policy system: last year's payment date against last year's expiry date (negative if paid after expiry)",
      "kind": "bins",
      "labels": [
        "Lapsed, revived after expiry",
        "0 to 2 days before expiry",
        "3 to 7 days before",
        "8 to 14 days before",
        "15 days or more before"
      ],
      "edges": [
        0,
        3,
        8,
        15
      ],
      "clip": [
        -60,
        60
      ],
      "score": {
        "type": "linear",
        "coef": 0.02496109767817558,
        "center": 5.414114583333333,
        "present": 0.12572173196232408,
        "missing": -0.17918543613283094
      },
      "ref": 1.2939591527890333e-17,
      "refFrom": "average",
      "suppliedShare": 0.573203125
    },
    {
      "key": "claim_last_year",
      "group": "history",
      "label": "Claim in the last policy year",
      "source": "Claims register, or the no-claim bonus reset on the insurer's renewal notice",
      "kind": "bins",
      "labels": [
        "No",
        "Yes"
      ],
      "edges": [
        0.5
      ],
      "clip": null,
      "score": {
        "type": "linear",
        "coef": -0.1848464673991872,
        "center": 0.07302083333333333,
        "present": 0.009555147532707003,
        "missing": -0.07510602833465907
      },
      "ref": 1.6209906680830776e-17,
      "refFrom": "average",
      "suppliedShare": 0.90265625
    },
    {
      "key": "ncb_percent",
      "group": "history",
      "label": "No-claim bonus",
      "source": "Insurer's renewal notice",
      "kind": "bins",
      "labels": [
        "0%",
        "20 to 25%",
        "35 to 45%",
        "50%"
      ],
      "edges": [
        20,
        35,
        50
      ],
      "clip": [
        0,
        65
      ],
      "score": {
        "type": "linear",
        "coef": 0.00979913200451088,
        "center": 24.475520833333334,
        "present": -0.0008658413930352618,
        "missing": 0.08636819053438691
      },
      "ref": 6.557182459047498e-17,
      "refFrom": "average",
      "suppliedShare": 0.989453125
    },
    {
      "key": "other_policies",
      "group": "history",
      "label": "Other policies held through you",
      "source": "Policy system: active policies for the same customer (health, life, other vehicles)",
      "kind": "bins",
      "labels": [
        "None",
        "One",
        "Two or more"
      ],
      "edges": [
        1,
        2
      ],
      "clip": [
        0,
        10
      ],
      "score": {
        "type": "linear",
        "coef": 0.18068620617035341,
        "center": 0.28153645833333335,
        "present": -0.001429757440782312,
        "missing": -0.041574236409414815
      },
      "ref": -1.310429990792709e-16,
      "refFrom": "average",
      "suppliedShare": 0.8666927083333333
    },
    {
      "key": "last_payment_route",
      "group": "history",
      "label": "How last year's premium was paid",
      "source": "Payment records: payment link or through the advisor (cash, cheque, transfer)",
      "kind": "levels",
      "labels": [
        "By payment link",
        "Through the advisor"
      ],
      "levels": [
        [
          "link"
        ],
        [
          "advisor"
        ]
      ],
      "score": {
        "type": "bins",
        "weights": [
          0.038299930517142,
          0.23897105644922398
        ],
        "missing": 0.17176230236591308
      },
      "ref": 0.13432291652487413,
      "refFrom": "average",
      "suppliedShare": 0.8701302083333333
    },
    {
      "key": "premium_change_pct",
      "group": "price",
      "label": "Change in premium against last year",
      "source": "Renewal notice premium against last year's premium",
      "kind": "bins",
      "labels": [
        "Down 5% or more",
        "About the same or a little lower",
        "Up less than 5%",
        "Up 5 to 10%",
        "Up 10 to 20%",
        "Up 20% or more"
      ],
      "edges": [
        -5,
        0.5,
        5,
        10,
        20
      ],
      "clip": [
        -40,
        100
      ],
      "score": {
        "type": "linear",
        "coef": -0.01757344356719044,
        "center": 2.566229166666667,
        "present": 0.0007159804029019432,
        "missing": -0.10139475417980863
      },
      "ref": 3.199119210280562e-18,
      "refFrom": "average",
      "suppliedShare": 0.9944010416666667
    },
    {
      "key": "premium_to_idv_pct",
      "group": "price",
      "label": "Premium as a share of insured value",
      "source": "Renewal premium divided by the insured declared value on the renewal notice",
      "kind": "bins",
      "labels": [
        "Under 2%",
        "2 to 3%",
        "3 to 4.5%",
        "4.5 to 7%",
        "7% or more"
      ],
      "edges": [
        2,
        3,
        4.5,
        7
      ],
      "clip": [
        0,
        25
      ],
      "score": {
        "type": "linear",
        "coef": -0.15828725772086466,
        "center": 4.37701484375,
        "present": 0.003260948612748576,
        "missing": 0.06403111454695291
      },
      "ref": -1.1995648976452038e-16,
      "refFrom": "average",
      "suppliedShare": 0.8933072916666667
    },
    {
      "key": "best_quote_saving_pct",
      "group": "price",
      "label": "How much cheaper the best other quote is",
      "source": "Quotes from other insurers for the same vehicle and cover",
      "kind": "bins",
      "labels": [
        "Under 2% cheaper",
        "2 to 5% cheaper",
        "5 to 10% cheaper",
        "10 to 15% cheaper",
        "15% or more cheaper"
      ],
      "edges": [
        2,
        5,
        10,
        15
      ],
      "clip": [
        0,
        50
      ],
      "score": {
        "type": "linear",
        "coef": -0.01681420292782139,
        "center": 5.454890625,
        "present": -0.007071692163080368,
        "missing": 0.038131600847744244
      },
      "ref": -2.512340379137723e-17,
      "refFrom": "average",
      "suppliedShare": 0.819765625
    },
    {
      "key": "needs_insurer_change",
      "group": "price",
      "label": "Renewal needs a change of insurer",
      "source": "Renewal notice: the current insurer has not offered renewal",
      "kind": "bins",
      "labels": [
        "No",
        "Yes"
      ],
      "edges": [
        0.5
      ],
      "clip": null,
      "score": {
        "type": "linear",
        "coef": -0.5551581680628631,
        "center": 0.025651041666666666,
        "present": 0.0032449539658844216,
        "missing": -0.14799438489020048
      },
      "ref": -5.060856970764046e-17,
      "refFrom": "average",
      "suppliedShare": 0.980390625
    },
    {
      "key": "vehicle_class",
      "group": "vehicle",
      "label": "Vehicle type",
      "source": "Policy schedule: vehicle class",
      "kind": "levels",
      "labels": [
        "Two-wheeler",
        "Car",
        "Commercial vehicle"
      ],
      "levels": [
        [
          "two_wheeler"
        ],
        [
          "car"
        ],
        [
          "commercial"
        ]
      ],
      "score": {
        "type": "bins",
        "weights": [
          -0.32926118666708853,
          0.3535967593648386,
          0.19892777150307359
        ],
        "missing": 0.22576994513147153
      },
      "ref": 0.06930986045396036,
      "refFrom": "average",
      "suppliedShare": 0.994765625
    },
    {
      "key": "vehicle_age",
      "group": "vehicle",
      "label": "Vehicle age",
      "source": "Policy schedule: year of manufacture or registration",
      "kind": "bins",
      "labels": [
        "1 to 2 years",
        "3 to 5 years",
        "6 to 8 years",
        "9 to 11 years",
        "12 years or more"
      ],
      "edges": [
        3,
        6,
        9,
        12
      ],
      "clip": [
        0,
        30
      ],
      "score": {
        "type": "linear",
        "coef": -0.042353083681603204,
        "center": 5.026432291666667,
        "present": -0.0008542433706832641,
        "missing": 0.049460829462354146
      },
      "ref": 1.9575812325312026e-17,
      "refFrom": "average",
      "suppliedShare": 0.87515625
    },
    {
      "key": "idv",
      "group": "vehicle",
      "label": "Insured value",
      "source": "Renewal notice: insured declared value",
      "kind": "bins",
      "labels": [
        "Under 1 lakh",
        "1 to 3 lakh",
        "3 to 6 lakh",
        "6 to 10 lakh",
        "10 lakh or more"
      ],
      "edges": [
        100000,
        300000,
        600000,
        1000000
      ],
      "clip": [
        10000,
        5000000
      ],
      "score": {
        "type": "linear",
        "coef": -1.3406812996427808e-07,
        "center": 271549.296875,
        "present": 0.003260948612748576,
        "missing": -0.016235752872570484
      },
      "ref": -2.358772176423255e-18,
      "refFrom": "average",
      "suppliedShare": 0.8933072916666667
    },
    {
      "key": "cover_type",
      "group": "vehicle",
      "label": "Cover",
      "source": "Policy schedule: package (comprehensive) or liability only",
      "kind": "levels",
      "labels": [
        "Comprehensive",
        "Third-party only"
      ],
      "levels": [
        [
          "comprehensive"
        ],
        [
          "third_party"
        ]
      ],
      "score": {
        "type": "bins",
        "weights": [
          0.22920019912411901,
          -0.06495307912394326
        ],
        "missing": 0.2847861693321181
      },
      "ref": 0.1743543000621538,
      "refFrom": "average",
      "suppliedShare": 0.9036458333333334
    },
    {
      "key": "on_loan",
      "group": "vehicle",
      "label": "Vehicle on a loan",
      "source": "Policy schedule: hypothecation to a lender",
      "kind": "bins",
      "labels": [
        "No",
        "Yes"
      ],
      "edges": [
        0.5
      ],
      "clip": null,
      "score": {
        "type": "linear",
        "coef": 0.5029407591843645,
        "center": 0.16791666666666666,
        "present": -0.009077718323116777,
        "missing": -0.03504254145030493
      },
      "ref": 1.5919593479111574e-16,
      "refFrom": "average",
      "suppliedShare": 0.8447916666666667
    },
    {
      "key": "days_left",
      "group": "contact",
      "label": "Days left to expiry",
      "source": "Expiry date on the renewal list",
      "kind": "bins",
      "labels": [
        "0 to 3 days",
        "4 to 7 days",
        "8 to 14 days",
        "15 to 22 days",
        "23 to 30 days"
      ],
      "edges": [
        4,
        8,
        15,
        23
      ],
      "clip": [
        0,
        30
      ],
      "score": {
        "type": "linear",
        "coef": 0.021169942303090338,
        "center": 14.956770833333334,
        "present": 0.0,
        "missing": 0.0009151589641440044
      },
      "ref": 1.2873816596092879e-17,
      "refFrom": "average",
      "suppliedShare": 1.0
    },
    {
      "key": "calls_attempted",
      "group": "contact",
      "label": "Calls tried this cycle",
      "source": "Call log",
      "kind": "bins",
      "labels": [
        "None",
        "One",
        "Two or three",
        "Four to six",
        "Seven or more"
      ],
      "edges": [
        1,
        2,
        4,
        7
      ],
      "clip": [
        0,
        10
      ],
      "score": {
        "type": "linear",
        "coef": -0.1467116729485429,
        "center": 1.99484375,
        "present": -0.0009869349607789795,
        "missing": 0.2457616136206996
      },
      "ref": 0.29167992887266586,
      "refFrom": "not contacted yet",
      "suppliedShare": 0.9902083333333334
    },
    {
      "key": "call_answered",
      "group": "contact",
      "label": "Answered a call this cycle",
      "source": "Call log",
      "kind": "bins",
      "labels": [
        "No",
        "Yes"
      ],
      "edges": [
        0.5
      ],
      "clip": null,
      "score": {
        "type": "linear",
        "coef": 0.7690566469697564,
        "center": 0.7633333333333333,
        "present": 0.0025749379320549963,
        "missing": -0.08483628756460818
      },
      "ref": -0.5844716359215257,
      "refFrom": "not contacted yet",
      "suppliedShare": 0.9904427083333334
    },
    {
      "key": "declined_on_call",
      "group": "contact",
      "label": "Said no on a call this cycle",
      "source": "Call log: outcome",
      "kind": "bins",
      "labels": [
        "No",
        "Yes"
      ],
      "edges": [
        0.5
      ],
      "clip": null,
      "score": {
        "type": "linear",
        "coef": -2.7010566871912842,
        "center": 0.176171875,
        "present": 0.0052508166126083895,
        "missing": -0.033264671313824046
      },
      "ref": 0.48110103767638546,
      "refFrom": "not contacted yet",
      "suppliedShare": 0.9897916666666666
    },
    {
      "key": "callback_booked",
      "group": "contact",
      "label": "Callback booked",
      "source": "Call log: outcome",
      "kind": "bins",
      "labels": [
        "No",
        "Yes"
      ],
      "edges": [
        0.5
      ],
      "clip": null,
      "score": {
        "type": "linear",
        "coef": 0.2511338999755048,
        "center": 0.12809895833333335,
        "present": 0.0008726578491393019,
        "missing": -0.11486357106247697
      },
      "ref": -0.03129733313991039,
      "refFrom": "not contacted yet",
      "suppliedShare": 0.9895572916666666
    },
    {
      "key": "message_replied",
      "group": "contact",
      "label": "Read or replied to a message",
      "source": "WhatsApp or SMS provider: read and reply receipts",
      "kind": "bins",
      "labels": [
        "No",
        "Yes"
      ],
      "edges": [
        0.5
      ],
      "clip": null,
      "score": {
        "type": "linear",
        "coef": 0.7424717782130952,
        "center": 0.174375,
        "present": -0.033823440440071253,
        "missing": 0.0334095596506091
      },
      "ref": -6.266081403749623e-16,
      "refFrom": "average",
      "suppliedShare": 0.828046875
    },
    {
      "key": "link_status",
      "group": "contact",
      "label": "Payment link",
      "source": "Payment link provider: sent and opened",
      "kind": "levels",
      "labels": [
        "No link sent",
        "Sent, not opened",
        "Opened"
      ],
      "levels": [
        [
          "none"
        ],
        [
          "sent"
        ],
        [
          "opened"
        ]
      ],
      "score": {
        "type": "bins",
        "weights": [
          -0.7742918577451481,
          0.23883530199548852,
          1.333043576784071
        ],
        "missing": -0.34855373170210313
      },
      "ref": -0.7742918577451481,
      "refFrom": "not contacted yet",
      "suppliedShare": 0.9796875
    },
    {
      "key": "whatsapp",
      "group": "contact",
      "label": "Reachable on WhatsApp",
      "source": "Customer record: WhatsApp consent",
      "kind": "bins",
      "labels": [
        "No",
        "Yes"
      ],
      "edges": [
        0.5
      ],
      "clip": null,
      "score": {
        "type": "linear",
        "coef": -0.006031496635624814,
        "center": 0.8237760416666666,
        "present": 0.00224634936408543,
        "missing": -0.07631862533368489
      },
      "ref": -1.2626166749860982e-17,
      "refFrom": "average",
      "suppliedShare": 0.971015625
    },
    {
      "key": "phone_valid",
      "group": "contact",
      "label": "Phone number works",
      "source": "Customer record and call log (a number that reached someone else is not valid)",
      "kind": "bins",
      "labels": [
        "No",
        "Yes"
      ],
      "edges": [
        0.5
      ],
      "clip": null,
      "score": {
        "type": "linear",
        "coef": 0.3238335142528639,
        "center": 0.9561458333333334,
        "present": -0.0014568871318813574,
        "missing": 0.1440695990144258
      },
      "ref": -3.576421566305517e-18,
      "refFrom": "average",
      "suppliedShare": 0.98890625
    },
    {
      "key": "advisor_renewal_rate",
      "group": "relationship",
      "label": "Advisor's past renewal rate",
      "source": "Last year's renewals by owning advisor or POSP",
      "kind": "bins",
      "labels": [
        "Under 60%",
        "60 to 69%",
        "70 to 79%",
        "80% or more"
      ],
      "edges": [
        60,
        70,
        80
      ],
      "clip": [
        0,
        100
      ],
      "score": {
        "type": "linear",
        "coef": 0.03826599918139854,
        "center": 71.22872395833333,
        "present": -0.0239745268893365,
        "missing": 0.19886583979095596
      },
      "ref": -1.7775133217175682e-17,
      "refFrom": "average",
      "suppliedShare": 0.8759895833333333
    },
    {
      "key": "complaint_last_year",
      "group": "relationship",
      "label": "Complaint in the last year",
      "source": "Grievance register",
      "kind": "bins",
      "labels": [
        "No",
        "Yes"
      ],
      "edges": [
        0.5
      ],
      "clip": null,
      "score": {
        "type": "linear",
        "coef": -0.5895922118160362,
        "center": 0.030546875,
        "present": 0.0028895518894603827,
        "missing": -0.0006791657760693015
      },
      "ref": -5.483016384671968e-16,
      "refFrom": "average",
      "suppliedShare": 0.86609375
    },
    {
      "key": "claim_settled_last_year",
      "group": "relationship",
      "label": "Claim settled in the last year",
      "source": "Claims register: a claim paid in the last year",
      "kind": "bins",
      "labels": [
        "No",
        "Yes"
      ],
      "edges": [
        0.5
      ],
      "clip": null,
      "score": {
        "type": "linear",
        "coef": 0.3061459935480892,
        "center": 0.05046875,
        "present": -0.00021896235073951922,
        "missing": -0.013805845491239123
      },
      "ref": 1.1098670449118571e-16,
      "refFrom": "average",
      "suppliedShare": 0.8825260416666667
    },
    {
      "key": "expiry_month",
      "group": "timing",
      "label": "Month of expiry",
      "source": "Expiry date",
      "kind": "levels",
      "labels": [
        "March",
        "October or November",
        "Another month"
      ],
      "levels": [
        [
          3
        ],
        [
          10,
          11
        ],
        [
          1,
          2,
          4,
          5,
          6,
          7,
          8,
          9,
          12
        ]
      ],
      "score": {
        "type": "bins",
        "weights": [
          0.25398337326747367,
          0.01152646241962464,
          0.1835234536451982
        ],
        "missing": 0.0
      },
      "ref": 0.16101523334494627,
      "refFrom": "average",
      "suppliedShare": 1.0
    },
    {
      "key": "expiry_month_part",
      "group": "timing",
      "label": "Start or end of the month",
      "source": "Expiry date: day 1 to 10, 11 to 20, or 21 onwards",
      "kind": "levels",
      "labels": [
        "Start of the month",
        "Middle of the month",
        "End of the month"
      ],
      "levels": [
        [
          "start"
        ],
        [
          "middle"
        ],
        [
          "end"
        ]
      ],
      "score": {
        "type": "bins",
        "weights": [
          0.2042658650219707,
          0.20757798730728688,
          0.03718943700302198
        ],
        "missing": 0.0
      },
      "ref": 0.1503919607504628,
      "refFrom": "average",
      "suppliedShare": 1.0
    }
  ],
  "notUsed": [
    "Gender",
    "Name",
    "Religion",
    "Caste",
    "Language",
    "Age of the customer",
    "Address"
  ],
  "bands": [
    {
      "key": "very",
      "label": "Very likely",
      "min": 0.8
    },
    {
      "key": "likely",
      "label": "Likely",
      "min": 0.6
    },
    {
      "key": "uncertain",
      "label": "Uncertain",
      "min": 0.4
    },
    {
      "key": "unlikely",
      "label": "Unlikely",
      "min": 0.0
    }
  ],
  "comparison": [
    {
      "key": "logistic",
      "label": "Logistic regression",
      "longLabel": "Logistic regression",
      "explainable": true,
      "rocAuc": 0.8897,
      "prAuc": 0.9364,
      "brier": 0.1239,
      "logLoss": 0.3889,
      "calGap": 0.022,
      "ece": 0.0097,
      "liftTop5": 1.4875,
      "lapseBottom5": 0.5112,
      "cvAuc": 0.8871,
      "cvAucSd": 0.0043
    },
    {
      "key": "scorecard",
      "label": "Scorecard",
      "longLabel": "Scorecard (logistic regression on banded factors)",
      "explainable": true,
      "rocAuc": 0.8892,
      "prAuc": 0.9363,
      "brier": 0.1243,
      "logLoss": 0.3899,
      "calGap": 0.0151,
      "ece": 0.0101,
      "liftTop5": 1.4906,
      "lapseBottom5": 0.5115,
      "cvAuc": 0.8855,
      "cvAucSd": 0.0043
    },
    {
      "key": "tree",
      "label": "Decision tree",
      "longLabel": "Decision tree",
      "explainable": false,
      "rocAuc": 0.8672,
      "prAuc": 0.9164,
      "brier": 0.1358,
      "logLoss": 0.4218,
      "calGap": 0.0216,
      "ece": 0.0084,
      "liftTop5": 1.4812,
      "lapseBottom5": 0.4955,
      "cvAuc": 0.867,
      "cvAucSd": 0.0042
    },
    {
      "key": "random_forest",
      "label": "Random forest",
      "longLabel": "Random forest",
      "explainable": false,
      "rocAuc": 0.8848,
      "prAuc": 0.9324,
      "brier": 0.1273,
      "logLoss": 0.4008,
      "calGap": 0.0665,
      "ece": 0.027,
      "liftTop5": 1.4788,
      "lapseBottom5": 0.5063,
      "cvAuc": 0.8824,
      "cvAucSd": 0.0043
    },
    {
      "key": "gbm",
      "label": "Gradient boosting",
      "longLabel": "Gradient boosting (histogram-based)",
      "explainable": false,
      "rocAuc": 0.8868,
      "prAuc": 0.9339,
      "brier": 0.1256,
      "logLoss": 0.3944,
      "calGap": 0.0173,
      "ece": 0.0084,
      "liftTop5": 1.4851,
      "lapseBottom5": 0.5063,
      "cvAuc": 0.8843,
      "cvAucSd": 0.0042
    },
    {
      "key": "naive_bayes",
      "label": "Naive Bayes",
      "longLabel": "Naive Bayes",
      "explainable": true,
      "rocAuc": 0.8697,
      "prAuc": 0.9239,
      "brier": 0.1438,
      "logLoss": 0.4688,
      "calGap": 0.1662,
      "ece": 0.0712,
      "liftTop5": 1.4749,
      "lapseBottom5": 0.487,
      "cvAuc": 0.8676,
      "cvAucSd": 0.0042
    },
    {
      "key": "knn",
      "label": "Nearest neighbours",
      "longLabel": "k-nearest neighbours",
      "explainable": false,
      "rocAuc": 0.8574,
      "prAuc": 0.9085,
      "brier": 0.1425,
      "logLoss": 0.4447,
      "calGap": 0.151,
      "ece": 0.0446,
      "liftTop5": 1.4457,
      "lapseBottom5": 0.4931,
      "cvAuc": 0.8541,
      "cvAucSd": 0.0062
    },
    {
      "key": "mlp",
      "label": "Neural network",
      "longLabel": "Small neural network",
      "explainable": false,
      "rocAuc": 0.886,
      "prAuc": 0.9333,
      "brier": 0.1261,
      "logLoss": 0.3952,
      "calGap": 0.0337,
      "ece": 0.0113,
      "liftTop5": 1.4867,
      "lapseBottom5": 0.5069,
      "cvAuc": 0.8834,
      "cvAucSd": 0.0043
    }
  ],
  "choice": {
    "rule": "Only models that explain each estimate factor by factor and run in the page are eligible (logistic regression, scorecard, naive Bayes). Among them the one with the lowest Brier score on the held-out test set is shipped, provided no tenth of the test set is more than 5 points from its average estimate. If a less explainable model ranks customers better by 0.01 ROC AUC or more on the test set and in cross-validation, the gap is reported and the explainable model is still shipped.",
    "why": "Logistic regression has the lowest Brier score (0.1239) of the models that explain each estimate factor by factor, and every tenth of the test set is within 2.2 points of its estimate.",
    "gap": null,
    "chosenTenths": [
      {
        "n": 960,
        "est": 0.06273858902275285,
        "actual": 0.071875
      },
      {
        "n": 960,
        "est": 0.2035696405535757,
        "actual": 0.19375
      },
      {
        "n": 960,
        "est": 0.43048102763972695,
        "actual": 0.41770833333333335
      },
      {
        "n": 960,
        "est": 0.5973363815812195,
        "actual": 0.5822916666666667
      },
      {
        "n": 960,
        "est": 0.7144388320907287,
        "actual": 0.7364583333333333
      },
      {
        "n": 960,
        "est": 0.8097154248215315,
        "actual": 0.8208333333333333
      },
      {
        "n": 960,
        "est": 0.8873553825688473,
        "actual": 0.878125
      },
      {
        "n": 960,
        "est": 0.9411855060998157,
        "actual": 0.940625
      },
      {
        "n": 960,
        "est": 0.9707725982061859,
        "actual": 0.9760416666666667
      },
      {
        "n": 960,
        "est": 0.9874373155711192,
        "actual": 0.9895833333333334
      }
    ]
  },
  "ceilingAuc": 0.9138,
  "historySeed": 20261121,
  "source": "Sample history made by tools/ml/make_history.py (synthetic, not real customers)",
  "trainedOn": "made_up_history"
};
