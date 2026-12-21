import { model, Schema } from 'mongoose';

interface SequenceCounter {
  _id: string;
  value: number;
}

const sequenceCounterSchema = new Schema<SequenceCounter>(
  {
    _id: { type: String, required: true },
    value: { type: Number, required: true, default: 0 },
  },
  { collection: 'sequencecounters' },
);

export const SequenceCounterModel = model<SequenceCounter>('SequenceCounter', sequenceCounterSchema);
