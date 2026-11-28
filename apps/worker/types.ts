type Product = {
  id: string;
  public: {
    title: string;
    category: string;
    description: string;
    condition: string;
    location: string;
    year: number;
    owner: string;
    bill_available: boolean;
    warranty: string;
    reason_for_selling: string;
    list_price: number;
    listed_at: string;
  };
  private: {
    floor_price: number;
    extras_to_offer: string[];
    seller_notes: string;
  };
};

export type { Product };
