import mongoose, { Document, Model, Schema } from 'mongoose';

const TICKET_PREFIX = 'TCK';
const TICKET_STATUS = 'PENDING' as const;

interface ITicketCounter extends Document {
  key: string;
  year: number;
  seq: number;
}

export interface ITicket extends Document {
  ticketId: string;
  userId: string;
  category: string;
  description: string;
  attachments: string[];
  allowContact: boolean;
  contactEmail: string | null;
  contactPhone: string | null;
  appVersion: string | null;
  deviceName: string | null;
  osVersion: string | null;
  resolution: string | null;
  status: typeof TICKET_STATUS;
  createdAt: Date;
  updatedAt: Date;
}

interface ITicketModel extends Model<ITicket> {
  generateTicketId(createdAt?: Date): Promise<string>;
}

const normalizeNullableString = (value: unknown) => {
  if (typeof value !== 'string') {
    return value ?? null;
  }

  const trimmedValue = value.trim();
  return trimmedValue.length > 0 ? trimmedValue : null;
};

const TicketCounterSchema = new Schema<ITicketCounter>(
  {
    key: { type: String, required: true, unique: true, trim: true },
    year: { type: Number, required: true, min: 2000 },
    seq: { type: Number, required: true, default: 0, min: 0 },
  },
  {
    versionKey: false,
    timestamps: false,
  }
);

const TicketSchema = new Schema<ITicket, ITicketModel>(
  {
    ticketId: {
      type: String,
      unique: true,
      trim: true,
      immutable: true,
      index: true,
    },
    userId: {
      type: String,
      required: [true, 'userId is required'],
      trim: true,
      index: true,
    },
    category: {
      type: String,
      required: [true, 'category is required'],
      trim: true,
      minlength: [2, 'category must be at least 2 characters'],
      maxlength: [100, 'category cannot exceed 100 characters'],
    },
    description: {
      type: String,
      required: [true, 'description is required'],
      trim: true,
      minlength: [10, 'description must be at least 10 characters'],
      maxlength: [5000, 'description cannot exceed 5000 characters'],
    },
    attachments: {
      type: [
        {
          type: String,
          trim: true,
        },
      ],
      default: [],
      validate: {
        validator: (attachments: string[]) =>
          attachments.every((item) => typeof item === 'string' && item.trim().length > 0),
        message: 'attachments must contain only non-empty strings',
      },
    },
    allowContact: {
      type: Boolean,
      required: [true, 'allowContact is required'],
    },
    contactEmail: {
      type: String,
      default: null,
      lowercase: true,
      trim: true,
      set: normalizeNullableString,
      validate: {
        validator: (value: string | null) =>
          value === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
        message: 'contactEmail must be a valid email address',
      },
    },
    contactPhone: {
      type: String,
      default: null,
      trim: true,
      set: normalizeNullableString,
      validate: {
        validator: (value: string | null) =>
          value === null || /^[0-9()+\-\s]{7,20}$/.test(value),
        message: 'contactPhone must be a valid phone number',
      },
    },
    appVersion: {
      type: String,
      default: null,
      trim: true,
      set: normalizeNullableString,
    },
    deviceName: {
      type: String,
      default: null,
      trim: true,
      set: normalizeNullableString,
    },
    osVersion: {
      type: String,
      default: null,
      trim: true,
      set: normalizeNullableString,
    },
    resolution: {
      type: String,
      default: null,
      trim: true,
      set: normalizeNullableString,
    },
    status: {
      type: String,
      default: TICKET_STATUS,
      enum: [TICKET_STATUS],
      immutable: true,
      index: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

TicketSchema.statics.generateTicketId = async function generateTicketId(createdAt = new Date()) {
  const year = createdAt.getUTCFullYear();
  const counterKey = `${TICKET_PREFIX}-${year}`;

  const counter = await TicketCounter.findOneAndUpdate(
    { key: counterKey },
    {
      $setOnInsert: { key: counterKey, year },
      $inc: { seq: 1 },
    },
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
    }
  );

  const sequence = String(counter.seq).padStart(4, '0');
  return `${TICKET_PREFIX}-${year}-${sequence}`;
};

TicketSchema.pre('validate', async function ticketValidation() {
  if (!this.ticketId) {
    this.ticketId = await (this.constructor as ITicketModel).generateTicketId();
  }

  if (this.allowContact) {
    if (!this.contactEmail && !this.contactPhone) {
      this.invalidate(
        'allowContact',
        'At least one of contactEmail or contactPhone is required when allowContact is true'
      );
    }
  } else {
    if (this.contactEmail !== null || this.contactPhone !== null) {
      this.invalidate(
        'allowContact',
        'contactEmail and contactPhone must be null when allowContact is false'
      );
    }

    this.contactEmail = null;
    this.contactPhone = null;
  }
});

TicketSchema.index({ createdAt: -1 });
TicketSchema.index({ userId: 1, createdAt: -1 });
TicketSchema.index({ userId: 1, status: 1, createdAt: -1 });

const TicketCounter =
  (mongoose.models.TicketCounter as Model<ITicketCounter>) ||
  mongoose.model<ITicketCounter>('TicketCounter', TicketCounterSchema, 'ticketCounters');

const Ticket =
  (mongoose.models.Ticket as ITicketModel) ||
  mongoose.model<ITicket, ITicketModel>('Ticket', TicketSchema, 'tickets');

export default Ticket;
